/**
 * Brainstorming's text rules (docs/specs/015-studio/brainstorming.md, Access and limits): a query's
 * length, and a title cut from a longer text at a word.
 */
import { QUERY_MAX, QUERY_MIN } from './limits'

/** The longest title a query or an idea shows. */
export const TITLE_MAX = 60

/** A query's text, trimmed, when it is 3 to 500 characters; else null. */
export const queryTextOf = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text.length >= QUERY_MIN && text.length <= QUERY_MAX ? text : null
}

/**
 * `text` at most `max` characters, cut at the last word that fits (with an ellipsis), or mid-word
 * when one word is longer than `max`.
 */
export const cutAtWord = (text: string, max: number): string => {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= max) return trimmed
  const room = trimmed.slice(0, max - 1)
  const lastSpace = room.lastIndexOf(' ')
  const cut = lastSpace > max / 2 ? room.slice(0, lastSpace) : room
  return `${cut.replace(/[\s,;:.!?-]+$/, '')}…`
}
