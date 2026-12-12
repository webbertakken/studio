/**
 * Brainstorming from the command line (docs/specs/015-studio/brainstorming.md; agent-access.md,
 * Commands): start a brainstorm, show a base query, follow a direction, ask a query of your own,
 * save a query's pictures and delete a brainstorm. Expanding runs `Expansion.run`, the page's own
 * order, over this client. `--wait` waits for the pictures and prints how long each moment took.
 */

import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Expansion, Fold, type ExpansionApi } from '../../src/shared/brainstorm/expansion'
import { messageOf, sleep } from '../../src/shared/kernel'
import {
  BrainstormAnswer,
  PICTURE_STYLE_IDS,
  type BrainstormPicture,
  type QueryView,
} from '../../src/shared/types/brainstorm'
import { StudioError, type StudioClient } from '../client/index'
import { operand, textFlag, usage, type Command, type CommandContext } from '../registry'
import { galleryCommand } from './brainstormGallery'
import {
  API,
  encoded,
  inFlight,
  PICTURE_READ_MS,
  secondsText,
  short,
  since,
  WAIT_DEFAULT_SECONDS,
  waitSecondsOf,
} from './brainstormShared'

const ID_PREFIX_MIN = 4

/** The brainstorm a reference names: a whole id or a unique prefix of at least four characters. */
const resolveBrainstorm = async (client: StudioClient, reference: string): Promise<string> => {
  if (reference.length < ID_PREFIX_MIN)
    throw usage(
      `"${reference}" is too short: give at least ${ID_PREFIX_MIN} characters of the id`,
      'yarn studio brainstorm list',
    )
  const { brainstorms } = await client.getJson(`${API}/brainstorms`, BrainstormAnswer.summaries)
  const matches = brainstorms.filter((brainstorm) => brainstorm.id.startsWith(reference))
  const [match] = matches
  if (match === undefined)
    throw new StudioError('notFound', `No brainstorm starts with ${reference}`, {
      fix: 'yarn studio brainstorm list',
    })
  if (matches.length > 1)
    throw usage(
      `${reference} names ${matches.length} brainstorms`,
      'give more characters of the id',
    )
  return match.id
}

/** The routes an expansion calls, over the CLI's client. */
const expansionApiOf = (client: StudioClient): ExpansionApi => ({
  focus: (brainstormId, queryId) =>
    client.postJson(
      `${API}/brainstorms/${encoded(brainstormId)}/focus`,
      { queryId },
      BrainstormAnswer.focus,
    ),
  view: async (queryId) =>
    (await client.getJson(`${API}/queries/${encoded(queryId)}`, BrainstormAnswer.view)).view,
  writeDirections: (queryId) =>
    client.postJson(
      `${API}/queries/${encoded(queryId)}/directions`,
      {},
      BrainstormAnswer.directions,
    ),
  writePictures: (queryId, lens) =>
    client.postJson(
      `${API}/queries/${encoded(queryId)}/pictures`,
      { lens },
      BrainstormAnswer.pictures,
    ),
  writeIdeas: (queryId) =>
    client.postJson(`${API}/queries/${encoded(queryId)}/ideas`, {}, BrainstormAnswer.ideas),
})

/** Every picture a view shows: its solution pictures, its Gallery's takes, then its ideas'. */
const picturesOf = (view: QueryView): BrainstormPicture[] => [
  ...view.pictures,
  ...view.gallery,
  ...view.directions.flatMap((direction) =>
    direction.ideas.flatMap((idea) => (idea.picture === null ? [] : [idea.picture])),
  ),
]

/** The moments an expansion reached, in seconds from its start (spec, Speed). */
type Timings = {
  directions: number | null
  firstPicture: number | null
  twelvePictures: number | null
  allPictures: number | null
}

/** The lines that show a base query: its text, its directions and ideas, and its pictures. */
const viewLines = (view: QueryView): string[] => {
  const pictures = picturesOf(view)
  const count = (state: BrainstormPicture['state']) =>
    pictures.filter((picture) => picture.state === state).length
  return [
    `query     ${view.query.id}  ${view.query.text}`,
    `trail     ${view.trail.map((step) => step.title).join(' > ')}`,
    ...view.directions.flatMap((direction) => [
      `direction ${direction.id}  ${direction.kind.padEnd(8)}  ${direction.title}: ${direction.text}`,
      ...direction.ideas.map((idea) => `  idea    ${idea.title}: ${idea.body}`),
    ]),
    ...view.pictures.map(
      (picture) =>
        `picture   ${short(picture.id)}  ${picture.slot.padEnd(4)}  ${picture.state.padEnd(10)}  ${picture.direction}`,
    ),
    `pictures  ${count('done')} done, ${pictures.filter(inFlight).length} in flight, ${count('failed')} failed, ${count('superseded')} set aside`,
  ]
}

/**
 * Expand a base query and, with `--wait`, read its pictures' states every `PICTURE_READ_MS` from
 * the start until none is in flight or the wait ends; answers its last view, the refusals and the
 * moments reached.
 */
const expand = async (
  context: CommandContext,
  client: StudioClient,
  target: { readonly brainstormId: string; readonly queryId: string },
  waitSeconds: number | null,
) => {
  const started = Date.now()
  const timings: Timings = {
    directions: null,
    firstPicture: null,
    twelvePictures: null,
    allPictures: null,
  }
  const refusals: string[] = []
  const shown: { view: QueryView | null } = { view: null }
  const note = (view: QueryView) => {
    shown.view = view
    const now = Date.now()
    if (timings.directions === null && view.directions.length > 0)
      timings.directions = since(started, now)
    const solutions = view.pictures.filter((picture) => picture.state === 'done').length
    if (
      timings.firstPicture === null &&
      picturesOf(view).some((picture) => picture.state === 'done')
    )
      timings.firstPicture = since(started, now)
    if (timings.twelvePictures === null && solutions >= 12)
      timings.twelvePictures = since(started, now)
  }
  const flying = () => (shown.view === null ? 0 : picturesOf(shown.view).filter(inFlight).length)
  // Read inside the polling loop and cleared when the expansion settles.
  const progress = { expanding: true }
  let said = -1
  const readPictures = async (until: number) => {
    while (Date.now() < until && (progress.expanding || flying() > 0)) {
      await sleep(PICTURE_READ_MS)
      if (flying() === 0) continue
      try {
        const { pictures } = await client.getJson(
          `${API}/queries/${encoded(target.queryId)}/pictures`,
          BrainstormAnswer.pictureStatuses,
        )
        if (shown.view !== null) note(Fold.statuses(shown.view, pictures))
        if (flying() !== said) context.say(`  waiting: ${(said = flying())} pictures in flight`)
      } catch (error) {
        // A blip while waiting is not the pictures failing (agent-access.md, The studio CLI).
        context.say(`  the studio could not be read (${messageOf(error)}); reading again`)
      }
    }
  }
  const expansion = Expansion.run(expansionApiOf(client), target, {
    onView: note,
    current: () => shown.view,
    onRefusal: (key, error) => {
      const message = messageOf(error)
      refusals.push(`${key.part} of ${short(key.queryId)}: ${message}`)
      context.say(`  refused: ${key.part}: ${message}`)
    },
  }).finally(() => {
    progress.expanding = false
  })
  const [expanded] = await Promise.all([
    expansion,
    waitSeconds === null ? undefined : readPictures(started + waitSeconds * 1000),
  ])
  const view = shown.view ?? expanded
  if (waitSeconds !== null && !picturesOf(view).some(inFlight))
    timings.allPictures = since(started, Date.now())
  return {
    lines: [
      ...viewLines(view),
      ...refusals.map((refusal) => `refused   ${refusal}`),
      `timing    directions ${secondsText(timings.directions)}, first picture ${secondsText(timings.firstPicture)}, twelve pictures ${secondsText(timings.twelvePictures)}, all pictures ${secondsText(timings.allPictures)}`,
    ],
    json: { view, refusals, timings },
  }
}

const startCommand: Command = {
  path: ['brainstorm', 'start'],
  usage: '<query> [--style s] [--model id] [--wait [s]]',
  summary: 'start a brainstorm and expand its root query',
  flags: {
    style: `the picture style: ${PICTURE_STYLE_IDS.join(', ')} (default illustration)`,
    model: 'the picture model (see brainstorm show; default the studio default)',
    wait: `wait for the pictures, at most s seconds (${WAIT_DEFAULT_SECONDS} by default)`,
  },
  run: async (context) => {
    const query = context.operands.join(' ').trim()
    const example =
      'yarn studio brainstorm start "How can a small town make its high street lively again?" --wait'
    if (query === '') throw usage('a query is needed', example)
    const style = textFlag(context, 'style')
    if (style !== null && !PICTURE_STYLE_IDS.some((each) => each === style))
      throw usage(`the style is one of ${PICTURE_STYLE_IDS.join(', ')}`, example)
    const model = textFlag(context, 'model')
    const waitSeconds = waitSecondsOf(context, example)
    const client = context.client()
    const { brainstorm } = await client.postJson(
      `${API}/brainstorms`,
      {
        query,
        ...(style === null ? {} : { pictureStyle: style }),
        ...(model === null ? {} : { pictureModelId: model }),
      },
      BrainstormAnswer.brainstorm,
    )
    context.say(`+ brainstorm ${short(brainstorm.id)}  ${brainstorm.title}`)
    const expanded = await expand(
      context,
      client,
      { brainstormId: brainstorm.id, queryId: brainstorm.rootQueryId },
      waitSeconds,
    )
    return {
      lines: [`brainstorm ${brainstorm.id}`, ...expanded.lines],
      json: { brainstorm, ...expanded.json },
    }
  },
}

const listCommand: Command = {
  path: ['brainstorm', 'list'],
  usage: '',
  summary: 'your brainstorms, newest first',
  run: async (context) => {
    const { brainstorms } = await context
      .client()
      .getJson(`${API}/brainstorms`, BrainstormAnswer.summaries)
    return {
      lines:
        brainstorms.length === 0
          ? ['no brainstorms yet']
          : brainstorms.map((each) => `${short(each.id)}  ${each.updatedAt}  ${each.title}`),
      json: { brainstorms },
    }
  },
}

const showCommand: Command = {
  path: ['brainstorm', 'show'],
  usage: '<id> [--query <queryId>]',
  summary: 'a base query: its directions, ideas and picture states',
  flags: { query: 'the query to show (default the brainstorm’s base query)' },
  run: async (context) => {
    const client = context.client()
    const id = await resolveBrainstorm(client, operand(context, showCommand, 0, 'brainstorm id'))
    const { brainstorm } = await client.getJson(
      `${API}/brainstorms/${encoded(id)}`,
      BrainstormAnswer.brainstorm,
    )
    const queryId = textFlag(context, 'query') ?? brainstorm.focusQueryId
    const { view } = await client.getJson(
      `${API}/queries/${encoded(queryId)}`,
      BrainstormAnswer.view,
    )
    return {
      lines: [
        `brainstorm ${brainstorm.id}  ${brainstorm.title}  (${brainstorm.queryCount} queries, style ${brainstorm.pictureStyle})`,
        ...viewLines(view),
      ],
      json: { brainstorm, view },
    }
  },
}

const followCommand: Command = {
  path: ['brainstorm', 'follow'],
  usage: '<queryId> [--wait [s]]',
  summary: 'make a direction the base query and expand it',
  flags: { wait: `wait for the pictures, at most s seconds (${WAIT_DEFAULT_SECONDS} by default)` },
  run: async (context) => {
    const queryId = operand(
      context,
      followCommand,
      0,
      'query id (in full, as brainstorm show prints it)',
    )
    const waitSeconds = waitSecondsOf(context, `yarn studio brainstorm follow ${queryId} --wait`)
    const client = context.client()
    const { view } = await client.getJson(
      `${API}/queries/${encoded(queryId)}`,
      BrainstormAnswer.view,
    )
    const expanded = await expand(
      context,
      client,
      { brainstormId: view.query.brainstormId, queryId },
      waitSeconds,
    )
    return expanded
  },
}

const askCommand: Command = {
  path: ['brainstorm', 'ask'],
  usage: '<id> <text> [--under <queryId>] [--wait [s]]',
  summary: 'add a query of your own and expand it',
  flags: {
    under: 'the query it goes under (default the brainstorm’s base query)',
    wait: `wait for the pictures, at most s seconds (${WAIT_DEFAULT_SECONDS} by default)`,
  },
  run: async (context) => {
    const reference = operand(context, askCommand, 0, 'brainstorm id')
    const text = context.operands.slice(1).join(' ').trim()
    if (text === '')
      throw usage(
        'the query’s text is needed',
        `yarn studio brainstorm ask ${reference} "What do the shops want?"`,
      )
    const waitSeconds = waitSecondsOf(
      context,
      `yarn studio brainstorm ask ${reference} "${text}" --wait`,
    )
    const client = context.client()
    const id = await resolveBrainstorm(client, reference)
    const { brainstorm } = await client.getJson(
      `${API}/brainstorms/${encoded(id)}`,
      BrainstormAnswer.brainstorm,
    )
    const parentId = textFlag(context, 'under') ?? brainstorm.focusQueryId
    const { query } = await client.postJson(
      `${API}/brainstorms/${encoded(id)}/queries`,
      { parentId, text },
      BrainstormAnswer.query,
    )
    context.say(`+ query ${query.id}  ${query.text}`)
    return expand(context, client, { brainstormId: id, queryId: query.id }, waitSeconds)
  },
}

const picturesCommand: Command = {
  path: ['brainstorm', 'pictures'],
  usage: '<queryId> --out <dir>',
  summary: 'save a query’s finished pictures',
  flags: { out: 'the folder to save them in' },
  run: async (context) => {
    const queryId = operand(context, picturesCommand, 0, 'query id')
    const out = textFlag(context, 'out')
    if (out === null)
      throw usage('--out is needed', `yarn studio brainstorm pictures ${queryId} --out ./pictures`)
    const client = context.client()
    const { view } = await client.getJson(
      `${API}/queries/${encoded(queryId)}`,
      BrainstormAnswer.view,
    )
    await mkdir(out, { recursive: true })
    const saved: string[] = []
    for (const picture of picturesOf(view)) {
      if (picture.imagePath === null) continue
      const response = await client.request('GET', picture.imagePath)
      const file = join(out, `${picture.slot}-${picture.position}-${short(picture.id)}.webp`)
      await writeFile(file, new Uint8Array(await response.arrayBuffer()))
      saved.push(file)
    }
    return {
      lines:
        saved.length === 0 ? ['no finished pictures yet'] : saved.map((file) => `saved   ${file}`),
      json: { saved },
    }
  },
}

const warmCommand: Command = {
  path: ['brainstorm', 'warm'],
  usage: '',
  summary: 'load the picture model on the workers, as opening the page does',
  run: async (context) => {
    const { queued } = await context.client().postJson(`${API}/warm`, {}, BrainstormAnswer.warm)
    return {
      lines: [
        queued === 0 ? 'warm-up: the workers are warm already' : `warm-up: ${queued} jobs queued`,
      ],
      json: { queued },
    }
  },
}

const deleteCommand: Command = {
  path: ['brainstorm', 'delete'],
  usage: '<id> [--dry-run]',
  summary: 'delete a brainstorm, its pictures and its queued jobs',
  flags: { 'dry-run': 'show what would be deleted, send nothing' },
  run: async (context) => {
    const client = context.client()
    const id = await resolveBrainstorm(client, operand(context, deleteCommand, 0, 'brainstorm id'))
    if (context.args.flags['dry-run'] === true)
      return {
        lines: [`- brainstorm ${short(id)} (dry run: nothing sent)`],
        json: { id, dryRun: true },
      }
    await client.deleteJson(`${API}/brainstorms/${encoded(id)}`, BrainstormAnswer.ok)
    return { lines: [`- brainstorm ${short(id)}`], json: { id, deleted: true } }
  },
}

export const brainstormCommands: ReadonlyArray<Command> = [
  listCommand,
  startCommand,
  showCommand,
  followCommand,
  askCommand,
  galleryCommand,
  picturesCommand,
  deleteCommand,
  warmCommand,
]
