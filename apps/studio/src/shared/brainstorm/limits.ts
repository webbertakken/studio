/**
 * Brainstorming's constants (docs/specs/015-studio/brainstorming.md). Each names where its value
 * comes from and the range it is safe in; a value tagged `(default)` in the spec is one here.
 */

import { memberOf } from '../kernel'

/** The game id of Brainstorming's picture jobs and the first segment of its R2 keys. */
export const BRAINSTORM_GAME_ID = 'brainstorm'

/**
 * The words model on Workers AI: Mistral Small 3.1, which does not think. Bench of 2026-12-14 (spec, Words): 2.1 to
 * 5.2 s a call, 15 to 20 neurons a call, 23 of 25 answers valid. It replaced Qwen3 30B, which Workers AI deprecated on
 * 2026-11-20.
 */
export const TEXT_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct'

/**
 * The model asked when `TEXT_MODEL`'s answer does not read twice. Bench: 1.9 to 5.1 s a call,
 * 24 to 62 neurons, every answer valid.
 */
export const SECOND_TEXT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'

/**
 * How long one words call may take: twice the slowest measured call, an `angles` batch of 14.2 s on Mistral Small 3.1;
 * 8 000 to 30 000.
 */
export const WORDS_TIMEOUT_MS = 30_000

/**
 * The neurons a day's (UTC) words calls may spend, under Workers AI's free 10 000 a day
 * (spec, Words, default); 0 to 9 500.
 */
export const DAILY_NEURON_BUDGET = 9_000

/** The words calls one operator may make in a minute (spec, Words, default): 8 expansions; 20 to 120. */
export const WORD_CALLS_PER_MINUTE = 60

/** Directions in one set (the sketch). */
export const DIRECTIONS_PER_SET = 4

/** Solution pictures in one lens (the sketch). */
export const PICTURES_PER_LENS = 6

/** Idea cards under one direction (the sketch). */
export const IDEAS_PER_DIRECTION = 3

/** The side of a picture in pixels (spec, Pictures, default): a multiple of 16; 384 to 768. */
export const PICTURE_SIZE = 512

/** The picture models Brainstorming offers, by registry id, in the picker's order. */
export const PICTURE_MODELS = [
  'flux2-klein-4b',
  'z-image-turbo-q4_k_m.gguf',
  'flux1-schnell',
] as const

/** The picture model when a brainstorm chose none: four steps, Apache-2.0, fits a 12 GB card. */
export const DEFAULT_PICTURE_MODEL = 'flux2-klein-4b'

/**
 * Pictures one operator may have queued or running (spec, Pictures: Limit; Webber, 2026-11-18): a full
 * Gallery (64 takes) and an expansion (24); 24 to 96.
 */
export const MAX_QUEUED_PICTURES = 96

/** The angles the Gallery's slider offers (spec, Gallery view). */
export const GALLERY_ANGLE_COUNTS = [16, 24, 32] as const
export type GalleryAngleCount = (typeof GALLERY_ANGLE_COUNTS)[number]

/** The slider's first value (spec, Gallery view, default). */
export const DEFAULT_GALLERY_ANGLES: GalleryAngleCount = 16

/**
 * The angles one `angles` call writes (spec, Gallery view, default): sixteen prompts of 15 to 35 words
 * fit its 1 600 tokens with room; 4 to 8.
 */
export const ANGLES_PER_CALL = 8

/** An angle's takes: one per prompt (Webber, 2026-11-18). */
export const TAKES_PER_ANGLE = 2

/** One of the slider's counts, or null. */
export const galleryAngleCountOf = (value: unknown): GalleryAngleCount | null =>
  memberOf(GALLERY_ANGLE_COUNTS, value)

/** Queries in one brainstorm (spec, Access and limits, default); 100 to 2 000. */
export const MAX_QUERIES = 500

/** Brainstorms one operator may keep (spec, Access and limits, default); 10 to 500. */
export const MAX_BRAINSTORMS = 100

/** A query's shortest length in characters, trimmed (spec, Access and limits). */
export const QUERY_MIN = 3

/** A query's longest length in characters, trimmed (spec, Access and limits). */
export const QUERY_MAX = 500

/**
 * How long a part may stay `writing` before another request may claim it: a Worker request cannot
 * outlive it; 30 000 to 120 000.
 */
export const PART_CLAIM_STALE_MS = 60_000

/** How often a page or the CLI reads a part that another request is writing (spec, Speed); 1 000 to 5 000. */
export const VIEW_POLL_MS = 2_000

/** How long pictures may wait queued before "Waiting for a worker" shows (spec, States and errors). */
export const WAITING_FOR_WORKER_MS = 20_000

/** The games whose assets are one unversioned `latest` object, written with one R2 put. */
export const UNVERSIONED_ASSET_GAMES: ReadonlySet<string> = new Set([BRAINSTORM_GAME_ID])

/** The game id of the jobs that only warm a picture model; their files are never stored (spec, Speed). */
export const WARM_UP_GAME_ID = '_warmup'

/** Warm-up jobs queued on arrival: one per worker usually online (spec, Speed, default); 1 to 4. */
export const WARM_UP_JOBS = 2

/**
 * No warm-up while a `brainstorm` or `_warmup` job changed this recently (spec, Speed, default): under
 * the 300 s a worker keeps a picture model warm, so a warm worker is left alone; 60 to 290.
 */
export const WARM_UP_QUIET_SECONDS = 240

/** The fixed prompt a warm-up paints: plain, so it costs what a real picture costs. */
export const WARM_UP_PROMPT = 'A small potted plant on a wooden table. Flat vector illustration'

/**
 * The longest answer each words call may write, in tokens: six picture prompts fit 900 with room;
 * the Gallery's `angles` call writes sixteen prompts (spec, Gallery view); 600 to 4 000.
 */
export const WORDS_MAX_TOKENS = {
  directions: 900,
  pictures: 900,
  ideas: 900,
  angles: 1_600,
} as const
