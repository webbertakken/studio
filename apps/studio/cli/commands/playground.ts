import { writeFile } from 'node:fs/promises'
/**
 * The Playground from the command line: `playground generate` makes one picture from a prompt
 * through the studio's `generate` role (a local model runs on the studio worker), and
 * `playground iterate` changes a whole picture through its `change` role; each waits for the
 * picture and saves it. Games use it for pictures that sit outside their content set (lesson and
 * catalogue art, the Minis' clay renders).
 */
import { sleep } from '../../src/shared/kernel'
import { GenerateSizes } from '../../src/shared/roles/generateSizes'
import { PlaygroundAnswer, type PlaygroundImage } from '../../src/shared/types/playground'
import { StudioError, type StudioClient } from '../client/index'
import { operand, textFlag, usage, type Command, type CommandContext } from '../registry'

const API = '/api/v1/playground'
/** How often a wait reads the Playground. */
const POLL_MS = 3_000
/** How long a generation is waited for. */
const WAIT_SECONDS = 600

const promptOf = (context: CommandContext, example: string): string => {
  const prompt = textFlag(context, 'prompt')
  if (prompt === null) throw usage('a prompt is needed', example)
  return prompt
}

/** Waits for a picture the studio queued, saves it to `--out`, and reports it. */
const settlePicture = async (
  context: CommandContext,
  client: StudioClient,
  image: PlaygroundImage,
) => {
  const until = Date.now() + WAIT_SECONDS * 1000
  let current = image
  for (;;) {
    const { images } = await client.getJson(`${API}/images`, PlaygroundAnswer.images)
    current = images.find((entry) => entry.id === image.id) ?? current
    if (current.status === 'failed')
      throw new StudioError(
        'unexpected',
        `Picture ${image.id} failed: ${current.error ?? 'no reason given'}`,
      )
    if (current.status === 'done' && current.picturePath !== null) break
    if (Date.now() > until)
      throw new StudioError(
        'unexpected',
        `Picture ${image.id} is not done after ${WAIT_SECONDS}s`,
        {
          fix: 'yarn studio jobs list --status running',
        },
      )
    context.say(`  waiting: ${current.status}`)
    await sleep(POLL_MS)
  }
  const out = textFlag(context, 'out')
  if (out !== null) {
    const response = await client.request('GET', current.picturePath)
    await writeFile(out, new Uint8Array(await response.arrayBuffer()))
  }
  return {
    lines: [
      `${current.id}  ${current.status}  ${current.modelId ?? '-'}  ${current.width ?? '?'}×${current.height ?? '?'}`,
      ...(out === null ? [] : [`saved   ${out}`]),
    ],
    json: { image: current, saved: out },
  }
}

const generateCommand: Command = {
  path: ['playground', 'generate'],
  usage: '--prompt <text> [--model id] [--size name] [--out file]',
  summary: 'make a picture on the studio worker and save it',
  flags: {
    prompt: 'what to draw',
    model: "the model (default: the generate role's)",
    size: 'landscape (1184 x 880, default), square (1024 x 1024) or small-square (512 x 512); square sizes on local models only',
    out: 'where to save the picture',
  },
  run: async (context) => {
    const prompt = promptOf(context, 'yarn studio playground generate --prompt "a red kite"')
    const model = textFlag(context, 'model')
    const size = textFlag(context, 'size')
    if (size !== null && GenerateSizes.of(size) === null)
      throw usage(
        `the size is ${GenerateSizes.names()}`,
        'yarn studio playground generate --prompt "a red kite" --size square',
      )
    const client = context.client()
    const { image } = await client.postJson(
      `${API}/images/generate`,
      {
        prompt,
        ...(model === null ? {} : { modelId: model }),
        ...(size === null ? {} : { size }),
      },
      PlaygroundAnswer.image,
    )
    return settlePicture(context, client, image)
  },
}

const iterateCommand: Command = {
  path: ['playground', 'iterate'],
  usage: '<picture id> --prompt <text> [--model id] [--out file]',
  summary: 'change a whole picture on the studio worker and save it',
  flags: {
    prompt: 'the change, as an instruction ("open both eyes")',
    model: "the model (default: the change role's)",
    out: 'where to save the picture',
  },
  run: async (context) => {
    const id = operand(context, iterateCommand, 0, 'picture id')
    const prompt = promptOf(
      context,
      `yarn studio playground iterate ${id} --prompt "open both eyes"`,
    )
    const model = textFlag(context, 'model')
    const client = context.client()
    const { image } = await client.postJson(
      `${API}/images/${encodeURIComponent(id)}/iterate`,
      { prompt, ...(model === null ? {} : { modelId: model }) },
      PlaygroundAnswer.image,
    )
    return settlePicture(context, client, image)
  },
}

const saveCommand: Command = {
  path: ['playground', 'save'],
  usage: '<picture id> [--out file]',
  summary: 'wait for a picture a run outlived, and save it',
  flags: { out: 'where to save the picture' },
  run: async (context) => {
    const id = operand(context, saveCommand, 0, 'picture id')
    const client = context.client()
    const { images } = await client.getJson(`${API}/images`, PlaygroundAnswer.images)
    const matches = images.filter((entry) => entry.id.startsWith(id))
    if (matches.length > 1)
      throw usage(`${id} names ${matches.length} pictures`, 'repeat with more characters of the id')
    const [image] = matches
    if (image === undefined)
      throw new StudioError('notFound', `No Playground picture ${id}`, {
        fix: 'yarn studio jobs list',
      })
    return settlePicture(context, client, image)
  },
}

export const playgroundCommands: ReadonlyArray<Command> = [
  generateCommand,
  iterateCommand,
  saveCommand,
]
