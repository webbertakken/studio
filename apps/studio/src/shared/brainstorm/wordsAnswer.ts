/**
 * Reading a words answer strictly (docs/specs/015-studio/brainstorming.md, Words; blueprint A8):
 * the text of a Workers AI answer, the first JSON object in it, then the call's decoder. Every
 * string is trimmed and cut to its length; an answer of the wrong count, order or an empty string
 * does not read. The model's text is untrusted: it is only ever shown as text.
 */

import { Codec, Json, Result, type Decoder, isPlainObject } from '../kernel'
import { DIRECTION_ORDER, type DirectionKind } from '../types/brainstorm'
import { ANGLES_PER_CALL, IDEAS_PER_DIRECTION, PICTURES_PER_LENS, TAKES_PER_ANGLE } from './limits'
import type { WordsCall, WordsRequest } from './prompts'

/** The longest each written field may be, in characters. */
const WORDS_LENGTHS = {
  title: 60,
  query: 200,
  direction: 40,
  prompt: 400,
  body: 600,
} as const

type WrittenDirection = {
  readonly kind: DirectionKind
  readonly title: string
  readonly query: string
}
type WrittenPicture = { readonly direction: string; readonly prompt: string }
type WrittenIdea = {
  readonly title: string
  readonly body: string
  readonly picture: string
}
/** A Gallery angle: its name and one prompt per take. */
type WrittenAngle = { readonly name: string; readonly prompts: ReadonlyArray<string> }

export type WordsAnswer =
  | { readonly call: 'directions'; readonly directions: ReadonlyArray<WrittenDirection> }
  | { readonly call: 'pictures'; readonly pictures: ReadonlyArray<WrittenPicture> }
  | { readonly call: 'ideas'; readonly ideas: ReadonlyArray<WrittenIdea> }
  | { readonly call: 'angles'; readonly angles: ReadonlyArray<WrittenAngle> }

/**
 * The text a Workers AI model answered: `response` as a string (or an object, as JSON), else the
 * chat completion's `choices[0].message.content`, else the responses API's first message text.
 */
export const textOf = (answer: unknown): string => {
  if (!isPlainObject(answer)) return typeof answer === 'string' ? answer : ''
  if (typeof answer.response === 'string') return answer.response
  if (isPlainObject(answer.response)) return JSON.stringify(answer.response)
  const choices = answer.choices
  if (Array.isArray(choices)) {
    const [first] = choices as unknown[]
    if (
      isPlainObject(first) &&
      isPlainObject(first.message) &&
      typeof first.message.content === 'string'
    )
      return first.message.content
  }
  const output = answer.output
  if (Array.isArray(output)) {
    for (const item of output as unknown[]) {
      if (!isPlainObject(item) || item.type !== 'message' || !Array.isArray(item.content)) continue
      const [content] = item.content as unknown[]
      if (isPlainObject(content) && typeof content.text === 'string') return content.text
    }
  }
  return ''
}

const CLOSER_OF: Record<string, string> = { '{': '}', '[': ']' }

/**
 * JSON whose closing brackets the model dropped, restored: a `]` or `}` that meets an unclosed
 * inner bracket first closes it (the model wrote `"q"]}` for `"q"}]}`), a stray closer is dropped,
 * and brackets still open at the end are closed. Strings are left alone.
 */
export const restoreClosers = (json: string): string => {
  const open: string[] = []
  let out = ''
  let inString = false
  let escaped = false
  for (const character of json) {
    if (inString) {
      out += character
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') inString = false
      continue
    }
    if (character === '"') inString = true
    if (character === '{' || character === '[') open.push(CLOSER_OF[character] ?? '')
    if (character === '}' || character === ']') {
      if (!open.includes(character)) continue
      while (open.length > 0 && open.at(-1) !== character) out += open.pop() ?? ''
      open.pop()
    }
    out += character
  }
  return out + open.toReversed().join('')
}

/** Whether `json` from `index` holds a key: whitespace, a string, whitespace, then a colon. */
const keyAt = (json: string, index: number): boolean =>
  /^\s*"(?:[^"\\]|\\.)*"\s*:/.test(json.slice(index))

/**
 * JSON whose objects the model opened with a bracket, restored: an array opener followed by a key
 * (`["name":`) can never be valid, so it opens an object, and after a comma it also closes the object
 * before it (the model wrote `],["name":` for `]},{"name":`). The closers that follow are left to
 * `restoreClosers`. Strings are left alone.
 */
export const restoreObjectOpeners = (json: string): string => {
  let out = ''
  let inString = false
  let escaped = false
  for (let index = 0; index < json.length; index += 1) {
    const character = json.charAt(index)
    if (inString) {
      out += character
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') inString = false
      continue
    }
    if (character === '"') inString = true
    if (character === '[' && keyAt(json, index + 1)) {
      out = out.trimEnd().endsWith(',') ? `${out.trimEnd().slice(0, -1)}},{` : `${out}{`
      continue
    }
    out += character
  }
  return out
}

/**
 * JSON whose objects in an array the model ran together, restored: in an object that stands in an
 * array, a key it already holds starts the next object (the model wrote `],"name":` for
 * `]},{"name":`, which parses as one object keeping only the last). An answer never means a key twice,
 * so JSON without a repeated key comes back unchanged. Strings are left alone.
 */
export const restoreRepeatedKeys = (json: string): string => {
  // Each open container, and for an object the keys it holds so far.
  const open: { readonly kind: '{' | '['; keys: Set<string> }[] = []
  let out = ''
  let index = 0
  while (index < json.length) {
    const character = json[index] ?? ''
    if (character === '"') {
      const string = /^"(?:[^"\\]|\\.)*"/.exec(json.slice(index))?.[0] ?? json.slice(index)
      const top = open.at(-1)
      const isKey = top?.kind === '{' && /^\s*:/.test(json.slice(index + string.length))
      if (isKey && top.keys.has(string) && open.at(-2)?.kind === '[') {
        out = `${out.trimEnd().replace(/,$/, '')}},{`
        top.keys = new Set()
      }
      if (isKey) top.keys.add(string)
      out += string
      index += string.length
      continue
    }
    if (character === '{' || character === '[') open.push({ kind: character, keys: new Set() })
    if (character === '}' || character === ']') open.pop()
    out += character
    index += 1
  }
  return out
}

/**
 * The text from its first `{` to its last `}`, parsed, or with the closers the model dropped
 * restored; null when there is none or it is still not JSON.
 */
export const firstJsonObject = (text: string): unknown => {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  const json = text.slice(start, end + 1)
  const candidates = [json, restoreClosers(json), restoreClosers(restoreObjectOpeners(json))].map(
    restoreRepeatedKeys,
  )
  for (const candidate of candidates) {
    const parsed = Json.parse(candidate)
    if (parsed.ok && parsed.value !== null) return parsed.value
  }
  return null
}

/** A count from a usage report: a finite, non-negative number, else 0. */
const numberOf = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0

/** The usage Workers AI reports with an answer; zero for anything it leaves out. */
export const usageOf = (
  answer: unknown,
): { neurons: number; promptTokens: number; completionTokens: number } => {
  const usage = isPlainObject(answer) && isPlainObject(answer.usage) ? answer.usage : {}
  return {
    neurons: numberOf(usage.neurons),
    promptTokens: numberOf(usage.prompt_tokens),
    completionTokens: numberOf(usage.completion_tokens),
  }
}

/** A non-empty string, trimmed and cut to `max` characters. */
const text =
  (max: number): Decoder<string> =>
  (value) => {
    const decoded = Codec.string(value)
    if (!decoded.ok) return decoded
    const trimmed = decoded.value.trim().replace(/\s+/g, ' ')
    return trimmed === ''
      ? Result.fail({ message: 'Expected a non-empty string' })
      : Result.ok(trimmed.slice(0, max))
  }

/** An array of exactly `count` items. */
const exactly =
  <T>(count: number, item: Decoder<T>): Decoder<T[]> =>
  (value) => {
    const decoded = Codec.array(item)(value)
    if (!decoded.ok) return decoded
    return decoded.value.length === count
      ? decoded
      : Result.fail({ message: `Expected exactly ${count} items, got ${decoded.value.length}` })
  }

const directions: Decoder<WordsAnswer> = (value) => {
  const decoded = Codec.object({
    directions: exactly(
      DIRECTION_ORDER.length,
      Codec.object({
        kind: Codec.oneOf(['broaden', 'stepBack', 'deepen']),
        title: text(WORDS_LENGTHS.title),
        query: text(WORDS_LENGTHS.query),
      }),
    ),
  })(value)
  if (!decoded.ok) return decoded
  const kinds = decoded.value.directions.map((direction) => direction.kind)
  return kinds.every((kind, index) => kind === DIRECTION_ORDER[index])
    ? Result.ok({ call: 'directions', directions: decoded.value.directions })
    : Result.fail({
        message: `Expected the kinds ${DIRECTION_ORDER.join(', ')}, got ${kinds.join(', ')}`,
      })
}

const pictures: Decoder<WordsAnswer> = (value) => {
  const decoded = Codec.object({
    pictures: exactly(
      PICTURES_PER_LENS,
      Codec.object({
        direction: text(WORDS_LENGTHS.direction),
        prompt: text(WORDS_LENGTHS.prompt),
      }),
    ),
  })(value)
  return decoded.ok ? Result.ok({ call: 'pictures', pictures: decoded.value.pictures }) : decoded
}

const ideas: Decoder<WordsAnswer> = (value) => {
  const decoded = Codec.object({
    ideas: exactly(
      IDEAS_PER_DIRECTION,
      Codec.object({
        title: text(WORDS_LENGTHS.title),
        body: text(WORDS_LENGTHS.body),
        picture: text(WORDS_LENGTHS.prompt),
      }),
    ),
  })(value)
  return decoded.ok ? Result.ok({ call: 'ideas', ideas: decoded.value.ideas }) : decoded
}

const angles: Decoder<WordsAnswer> = (value) => {
  const decoded = Codec.object({
    angles: exactly(
      ANGLES_PER_CALL,
      Codec.object({
        name: text(WORDS_LENGTHS.direction),
        prompts: exactly(TAKES_PER_ANGLE, text(WORDS_LENGTHS.prompt)),
      }),
    ),
  })(value)
  return decoded.ok ? Result.ok({ call: 'angles', angles: decoded.value.angles }) : decoded
}

const DECODERS: Record<WordsCall, Decoder<WordsAnswer>> = { directions, pictures, ideas, angles }

/** A name as angles are compared: letters and digits only, lower case. */
const nameKey = (name: string): string => name.toLowerCase().replaceAll(/[^\p{L}\p{N}]+/gu, '')

/**
 * Why a Gallery batch cannot stand, or null: an angle the operator has already (a taken name), or one
 * named twice in the batch (spec, Gallery view: the angles differ from each other).
 */
const anglesRepeat = (answer: WordsAnswer, taken: ReadonlyArray<string>): string | null => {
  if (answer.call !== 'angles') return null
  const seen = new Set(taken.map(nameKey))
  const written = new Set<string>()
  for (const { name } of answer.angles) {
    const key = nameKey(name)
    if (seen.has(key)) return `repeats a taken angle: ${name}`
    if (written.has(key)) return `names one angle twice: ${name}`
    written.add(key)
  }
  return null
}

/**
 * Read a model's answer for a request: its text, the first JSON object, then the call's shape; a
 * Gallery batch must also name only new angles.
 */
export const readWordsAnswer = (
  request: WordsRequest,
  answer: unknown,
): Result<WordsAnswer, { readonly message: string }> => {
  const value = firstJsonObject(textOf(answer))
  if (value === null) return Result.fail({ message: 'no JSON object in the answer' })
  const decoded = DECODERS[request.call](value)
  if (!decoded.ok) return Result.fail({ message: decoded.violation.message })
  const repeat = request.call === 'angles' ? anglesRepeat(decoded.value, request.taken) : null
  return repeat === null ? decoded : Result.fail({ message: repeat })
}
