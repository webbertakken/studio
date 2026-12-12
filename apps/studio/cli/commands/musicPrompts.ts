/**
 * `music-prompts list|put|show|status|delete`: a project's Suno recipes, one per track
 * (docs/specs/015-studio/music-and-sfx.md, "Music prompts"). Agents write them here; Webber pastes
 * them from the studio page. A track is named by its track name, its title or an id prefix.
 */

import { readFile } from 'node:fs/promises'
import { Codec, isPlainObject } from '../../src/shared/kernel'
import { GameMusic } from '../../src/shared/kernel'
import {
  MUSIC_PROMPT_STATUSES,
  checkMusicPromptDraft,
  decodeMusicPromptAnswer,
  decodeMusicPromptsAnswer,
  isMusicPromptStatus,
  musicPromptChanged,
  type CheckedMusicPrompt,
  type MusicPrompt,
} from '../../src/shared/musicPrompts/musicPrompt'
import { table } from '../output'
import { operand, textFlag, usage, type Command, type CommandContext } from '../registry'

const API = '/api/v1/music'

const STATUS_CHOICES = 'new, copied, used or uploaded'

const isDryRun = (context: CommandContext) => context.args.flags['dry-run'] === true

const listOf = async (context: CommandContext, game: string): Promise<ReadonlyArray<MusicPrompt>> =>
  (
    await context
      .client()
      .getJson(`${API}/prompts?project=${encodeURIComponent(game)}`, decodeMusicPromptsAnswer)
  ).prompts

/** The project's prompt a reference names: its track name, its title, or an id prefix of 4 or more. */
async function promptNamed(context: CommandContext, game: string, reference: string) {
  const prompts = await listOf(context, game)
  const trackName = GameMusic.trackName(reference)
  const byTrack = prompts.find((prompt) => prompt.trackName === trackName)
  if (byTrack) return byTrack
  const byId =
    reference.length >= 4 ? prompts.filter((prompt) => prompt.id.startsWith(reference)) : []
  if (byId.length === 1 && byId[0]) return byId[0]
  const tracks = prompts.map((prompt) => prompt.trackName).join(', ') || 'none'
  throw usage(
    `No music prompt ${reference} in ${game}; its tracks: ${tracks}`,
    `yarn studio music-prompts list ${game}`,
  )
}

/** Every prompt of a `put` file, checked; the whole file is refused on the first fault. */
function promptsInFile(text: string, fix: string): CheckedMusicPrompt[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = null
  }
  if (!Array.isArray(parsed)) throw usage('The file is not a JSON array of prompts', fix)
  const checked = parsed.map((entry: unknown, index) => {
    const fields: Readonly<Record<string, unknown>> = isPlainObject(entry) ? entry : {}
    const field = (name: string) => (typeof fields[name] === 'string' ? fields[name] : '')
    const draft = checkMusicPromptDraft({
      title: field('title'),
      use: field('use'),
      style: field('style'),
      lyrics: field('lyrics'),
      exclude: field('exclude'),
      notes: field('notes'),
    })
    if (!draft.ok) {
      const named = field('title') === '' ? '' : ` (${field('title')})`
      throw usage(`prompt ${index + 1}${named}: ${draft.reason}`, fix)
    }
    return draft.value
  })
  const seen = new Set<string>()
  for (const prompt of checked) {
    if (seen.has(prompt.trackName)) throw usage(`The file names ${prompt.trackName} twice`, fix)
    seen.add(prompt.trackName)
  }
  return checked
}

const fieldsOf = (prompt: CheckedMusicPrompt) => ({
  title: prompt.title,
  use: prompt.use,
  style: prompt.style,
  lyrics: prompt.lyrics,
  exclude: prompt.exclude,
  notes: prompt.notes,
})

const listCommand: Command = {
  path: ['music-prompts', 'list'],
  usage: '<project>',
  summary: "a project's music prompts: track, use, status, revision",
  run: async (context) => {
    const game = operand(context, listCommand, 0, 'project')
    const prompts = await listOf(context, game)
    if (prompts.length === 0) {
      return {
        lines: [
          `No music prompts for ${game}. Add them: yarn studio music-prompts put ${game} --file prompts.json`,
        ],
        json: { prompts },
      }
    }
    return {
      lines: table([
        ['track', 'use', 'status', 'revision', 'title'],
        ...prompts.map((prompt) => [
          prompt.trackName,
          prompt.use,
          prompt.status,
          `r${prompt.revision}`,
          prompt.title,
        ]),
      ]),
      json: { prompts },
    }
  },
}

const putCommand: Command = {
  path: ['music-prompts', 'put'],
  usage: '<project> --file <prompts.json> [--dry-run]',
  summary: 'create or edit prompts from a file, matched by track name',
  flags: {
    file: 'a JSON array of { title, use, style, lyrics?, exclude?, notes? }',
    'dry-run': 'show each change only',
  },
  run: async (context) => {
    const game = operand(context, putCommand, 0, 'project')
    const fix = `yarn studio music-prompts put ${game} --file prompts.json`
    const file = textFlag(context, 'file')
    if (file === null) throw usage('Missing --file', fix)
    const wanted = promptsInFile(await readFile(file, 'utf8'), fix)
    const existing = await listOf(context, game)
    const dry = isDryRun(context)
    const lines: string[] = []
    const changes: unknown[] = []

    for (const prompt of wanted) {
      const current = existing.find((stored) => stored.trackName === prompt.trackName)
      if (!current) {
        lines.push(`+ ${prompt.trackName} ${dry ? 'would be created' : 'created'}`)
        if (!dry) {
          changes.push(
            await context
              .client()
              .postJson(`${API}/prompts`, { project: game, ...fieldsOf(prompt) }, Codec.unknown),
          )
        }
      } else if (musicPromptChanged(current, prompt)) {
        const revisions = `(r${current.revision} -> r${current.revision + 1})`
        lines.push(`~ ${prompt.trackName} ${dry ? 'would be edited' : 'edited'} ${revisions}`)
        if (!dry) {
          changes.push(
            await context.client().patchJson(
              `${API}/prompts/${current.id}`,
              {
                ...fieldsOf(prompt),
                revision: current.revision,
              },
              Codec.unknown,
            ),
          )
        }
      } else {
        lines.push(`= ${prompt.trackName} unchanged`)
      }
    }
    if (dry) lines.push('dry run; nothing was sent')
    return { lines, json: dry ? { dryRun: true, lines } : { changes } }
  },
}

const showCommand: Command = {
  path: ['music-prompts', 'show'],
  usage: '<project> <track>',
  summary: 'one music prompt, every field',
  run: async (context) => {
    const game = operand(context, showCommand, 0, 'project')
    const prompt = await promptNamed(context, game, operand(context, showCommand, 1, 'track'))
    return {
      lines: [
        `${prompt.title} (${prompt.trackName}) ${prompt.use}, ${prompt.status}, r${prompt.revision}`,
        `style: ${prompt.style}`,
        `lyrics: ${prompt.lyrics || '-'}`,
        `exclude: ${prompt.exclude || '-'}`,
        `notes: ${prompt.notes || '-'}`,
        `id ${prompt.id}, by ${prompt.updatedBy} at ${prompt.updatedAt}`,
      ],
      json: { prompt },
    }
  },
}

const statusCommand: Command = {
  path: ['music-prompts', 'status'],
  usage: `<project> <track> <${MUSIC_PROMPT_STATUSES.join('|')}>`,
  summary: 'set how far a track got',
  run: async (context) => {
    const game = operand(context, statusCommand, 0, 'project')
    const reference = operand(context, statusCommand, 1, 'track')
    const status = operand(context, statusCommand, 2, 'status')
    if (!isMusicPromptStatus(status)) {
      throw usage(
        `The status is ${STATUS_CHOICES}, not ${status}`,
        `yarn studio music-prompts status ${game} ${reference} used`,
      )
    }
    const prompt = await promptNamed(context, game, reference)
    if (isDryRun(context)) {
      return {
        lines: [
          `~ ${prompt.trackName} would be ${prompt.status} -> ${status} (dry run; nothing was sent)`,
        ],
        json: { dryRun: true },
      }
    }
    const answer = await context
      .client()
      .postJson(`${API}/prompts/${prompt.id}/status`, { status }, decodeMusicPromptAnswer)
    return { lines: [`~ ${prompt.trackName} ${prompt.status} -> ${status}`], json: answer }
  },
}

const deleteCommand: Command = {
  path: ['music-prompts', 'delete'],
  usage: '<project> <track> [--dry-run]',
  summary: 'delete a music prompt and its revisions',
  flags: { 'dry-run': 'show the change only' },
  run: async (context) => {
    const game = operand(context, deleteCommand, 0, 'project')
    const prompt = await promptNamed(context, game, operand(context, deleteCommand, 1, 'track'))
    if (isDryRun(context)) {
      return {
        lines: [`- ${prompt.trackName} would be deleted (dry run; nothing was sent)`],
        json: { dryRun: true },
      }
    }
    const answer = await context.client().deleteJson(`${API}/prompts/${prompt.id}`, Codec.unknown)
    return { lines: [`- ${prompt.trackName} deleted`], json: answer }
  },
}

export const musicPromptCommands: ReadonlyArray<Command> = [
  listCommand,
  putCommand,
  showCommand,
  statusCommand,
  deleteCommand,
]
