/**
 * What the Brainstorming commands share (docs/specs/015-studio/brainstorming.md; agent-access.md,
 * Commands): the routes' root, `--wait`, and how a picture's moment is read.
 */
import type { BrainstormPicture } from '../../src/shared/types/brainstorm'
import { usage, type CommandContext } from '../registry'

export const API = '/api/v1/brainstorm'
/** How long `--wait` waits for the pictures when it names no seconds (blueprint A17). */
export const WAIT_DEFAULT_SECONDS = 120
/**
 * How often `--wait` reads the pictures' states, from the start of an expansion: the page hears of a
 * finished picture on its realtime channel at once, so the moments the CLI prints stay within this
 * of what the page shows (spec, Speed); 250 to 2000.
 */
export const PICTURE_READ_MS = 500

export const short = (id: string): string => id.slice(0, 8)
export const encoded = encodeURIComponent

/** `--wait` in seconds (bare: the default), null without it, or a usage error. */
export const waitSecondsOf = (context: CommandContext, fix: string): number | null => {
  const wait = context.args.flags.wait
  if (wait === undefined) return null
  const seconds = typeof wait === 'string' ? Number(wait) : WAIT_DEFAULT_SECONDS
  if (!Number.isFinite(seconds) || seconds <= 0)
    throw usage(`--wait ${String(wait)} is no number of seconds`, fix)
  return seconds
}

export const inFlight = (picture: BrainstormPicture) =>
  picture.state === 'queued' || picture.state === 'running'

/** Seconds since `started`, to one decimal. */
export const since = (started: number, now: number): number =>
  Math.round((now - started) / 100) / 10

/** A timing in whole seconds, or `-` when the moment was not reached. */
export const secondsText = (value: number | null): string => (value === null ? '-' : `${value}s`)
