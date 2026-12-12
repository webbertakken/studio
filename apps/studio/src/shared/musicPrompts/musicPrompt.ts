/**
 * A music prompt: one track's recipe for Suno's Custom mode, which Webber pastes by hand
 * (docs/specs/015-studio/music-and-sfx.md, "Music prompts"). Shared by the routes that store it and
 * the page that edits it, so both refuse the same drafts.
 */

import { Codec, type Decoder, isOneOf } from '../kernel'
import { GameMusic } from '../kernel'

export const MUSIC_PROMPT_USES = ['lobby', 'match', 'tension'] as const
export type MusicPromptUse = (typeof MUSIC_PROMPT_USES)[number]

export const MUSIC_PROMPT_STATUSES = ['new', 'copied', 'used', 'uploaded'] as const
export type MusicPromptStatus = (typeof MUSIC_PROMPT_STATUSES)[number]

/** Suno v6's field limits, the title kept to the API's 80 so a prompt fits generation too. */
export const MUSIC_PROMPT_LIMITS = {
  title: 80,
  style: 1000,
  lyrics: 5000,
  exclude: 1000,
  notes: 1000,
} as const

export type MusicPromptTextField = keyof typeof MUSIC_PROMPT_LIMITS

/** The fields an author writes. */
export type MusicPromptDraft = {
  readonly title: string
  readonly use: MusicPromptUse
  readonly style: string
  readonly lyrics: string
  readonly exclude: string
  readonly notes: string
}

/** A draft as it arrives: the Suno extras optional, the use not yet known to be one of three. */
export type MusicPromptInput = Omit<MusicPromptDraft, 'use' | 'lyrics' | 'exclude' | 'notes'> & {
  readonly use: string
  readonly lyrics?: string
  readonly exclude?: string
  readonly notes?: string
}

export type CheckedMusicPrompt = MusicPromptDraft & { readonly trackName: string }

type Checked = { ok: true; value: CheckedMusicPrompt } | { ok: false; reason: string }

/** A stored prompt, as the routes answer it. */
export type MusicPrompt = CheckedMusicPrompt & {
  readonly id: string
  readonly game: string
  readonly revision: number
  readonly status: MusicPromptStatus
  /** The revision the status was set at. */
  readonly statusRevision: number
  readonly updatedAt: string
  readonly updatedBy: string
}

export type MusicPromptRevision = MusicPromptDraft & {
  readonly revision: number
  readonly actorLabel: string
  readonly createdAt: string
}

const FILE_UNSAFE = /[/\\:*?"<>|\p{Cc}]/u

const isMusicPromptUse = (value: string): value is MusicPromptUse =>
  isOneOf(MUSIC_PROMPT_USES, value)

export const isMusicPromptStatus = (value: string): value is MusicPromptStatus =>
  isOneOf(MUSIC_PROMPT_STATUSES, value)

/** A key of `MUSIC_PROMPT_LIMITS`, whose keys are exactly the text fields. */
const isTextField = (key: string): key is MusicPromptTextField =>
  Object.hasOwn(MUSIC_PROMPT_LIMITS, key)

/** The first text field over its limit, or null. */
const overLimitField = (
  draft: Pick<MusicPromptDraft, MusicPromptTextField>,
): MusicPromptTextField | null =>
  Object.keys(MUSIC_PROMPT_LIMITS)
    .filter(isTextField)
    .find((field) => draft[field].length > MUSIC_PROMPT_LIMITS[field]) ?? null

/** A draft trimmed and checked against Suno's limits; a field over its limit is refused, never cut. */
export function checkMusicPromptDraft(input: MusicPromptInput): Checked {
  const draft = {
    title: input.title.trim(),
    use: input.use,
    style: input.style.trim(),
    lyrics: (input.lyrics ?? '').trim(),
    exclude: (input.exclude ?? '').trim(),
    notes: (input.notes ?? '').trim(),
  }
  if (draft.title === '') return { ok: false, reason: 'title is required' }
  if (draft.style === '') return { ok: false, reason: 'style is required' }
  const over = overLimitField(draft)
  if (over !== null) {
    return { ok: false, reason: `${over} is over ${MUSIC_PROMPT_LIMITS[over]} characters` }
  }
  if (FILE_UNSAFE.test(draft.title)) {
    return { ok: false, reason: 'title cannot hold / \\ : * ? " < > | or control characters' }
  }
  const trackName = GameMusic.trackName(draft.title)
  if (trackName === '') return { ok: false, reason: 'title needs a letter or digit' }
  if (!isMusicPromptUse(draft.use)) return { ok: false, reason: 'use is lobby, match or tension' }
  return { ok: true, value: { ...draft, use: draft.use, trackName } }
}

/** Whether `next` differs from `current` in any field an author writes. */
export const musicPromptChanged = (current: MusicPromptDraft, next: MusicPromptDraft): boolean =>
  (['title', 'use', 'style', 'lyrics', 'exclude', 'notes'] as const).some(
    (field) => current[field] !== next[field],
  )

const draftCodec = {
  title: Codec.string,
  use: Codec.oneOf(MUSIC_PROMPT_USES),
  style: Codec.string,
  lyrics: Codec.string,
  exclude: Codec.string,
  notes: Codec.string,
}

const decodeMusicPrompt: Decoder<MusicPrompt> = Codec.object({
  ...draftCodec,
  trackName: Codec.string,
  id: Codec.string,
  game: Codec.string,
  revision: Codec.number,
  status: Codec.oneOf(MUSIC_PROMPT_STATUSES),
  statusRevision: Codec.number,
  updatedAt: Codec.string,
  updatedBy: Codec.string,
})

/** `GET /prompts?game=`. */
export const decodeMusicPromptsAnswer: Decoder<{ readonly prompts: readonly MusicPrompt[] }> =
  Codec.object({ prompts: Codec.array(decodeMusicPrompt) })

/** `PATCH /prompts/:id` and `POST /prompts/:id/status`. */
export const decodeMusicPromptAnswer: Decoder<{ readonly prompt: MusicPrompt }> = Codec.object({
  prompt: decodeMusicPrompt,
})

/** `GET /prompts/:id/revisions`. */
export const decodeMusicPromptRevisionsAnswer: Decoder<{
  readonly revisions: readonly MusicPromptRevision[]
}> = Codec.object({
  revisions: Codec.array(
    Codec.object({
      ...draftCodec,
      revision: Codec.number,
      actorLabel: Codec.string,
      createdAt: Codec.string,
    }),
  ),
})
