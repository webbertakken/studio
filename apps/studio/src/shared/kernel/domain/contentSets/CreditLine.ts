/**
 * A credit line as keys (docs/specs/015-studio/content-sets.md#provenance-and-credit-line): its parts, each a key of
 * the platform `credits` catalogue with its slots, worded by every reader in its own locale and joined by " · ". The
 * English words live here so a server can write the finished English line beside the keys; the `credits` catalogue
 * (`@shared/tavern-ui/credits`) takes them in whole and owns their Dutch. "Created with Grok" is xAI's attribution
 * and reads the same in every locale.
 */

import { Codec } from '../../fabric/codec/combinators'
import { isPlainObject } from '../../fabric/codec/Decoder'
import { isOneOf } from '../../fabric/patterns/isOneOf'
import { Locale } from '../../fabric/text/Locale'
import { MessageFormat } from '../../fabric/text/MessageFormat'

/** Every credit line's words in English: the source catalogue of the `credits.line.*` and `credits.source.*` keys. */
export const CREDIT_LINE_EN_GB = {
  'credits.line.grok': 'Created with Grok',
  'credits.line.aiPicture': 'Picture made with AI',
  'credits.line.invented': 'Invented by the minis.gg studio',
  'credits.line.photo': 'Photo: {author}',
  'credits.line.photoCcBy': 'Photo: {author} (CC BY)',
  'credits.line.photoOn': 'Photo: {author} on {source}',
  'credits.line.photoOnCcBy': 'Photo: {author} on {source} (CC BY)',
  'credits.line.library': '{name} ({licence})',
  'credits.line.aiDifferences': 'Differences made with AI',
  'credits.line.aiPictureAndDifferences': 'Picture and differences made with AI',
  'credits.line.aiMade': 'Made with AI',
  'credits.line.aiMadeByStudio': 'Made with AI by the minis.gg studio',
  'credits.line.aiMadeByModel': 'Made with AI · {model}',
  'credits.line.puzzleMadeAndChecked': 'Puzzle made by its generator and checked by a solver',
  'credits.line.pictureAndPuzzleMade': 'Picture made with AI, puzzle made by its generator',
  'credits.line.artwork': '{title}, {artist}, {year} · {museum}, public domain',
  'credits.line.drawing': 'Drawing: {name} ({licence})',
  'credits.line.inventedLogo': 'Invented logo · minis.gg studio',
  'credits.source.unrecorded': 'Credit being recorded',
  'credits.source.libraryWork': '{name}, {licence}',
  'credits.source.ownPhotos': 'Photos by the minis.gg studio',
  'credits.source.ownPhotosUnder':
    'Photos by the minis.gg studio, {licence, select, cc0 {CC0} public-domain {public domain} cc-by {CC BY} pexels {Pexels licence} unsplash {Unsplash licence} other {{licence}}}',
  'credits.source.photoPlace': '{place}',
  'credits.source.photoPlaceUnder':
    '{place}, {licence, select, cc0 {CC0} public-domain {public domain} cc-by {CC BY} pexels {Pexels licence} unsplash {Unsplash licence} other {{licence}}}',
} as const

export type CreditLineKey = keyof typeof CREDIT_LINE_EN_GB

/** The slots of each templated key: an author, a source, a work's name and licence, a model's name. */
export type CreditLineSlots = {
  readonly 'credits.line.photo': { readonly author: string }
  readonly 'credits.line.photoCcBy': { readonly author: string }
  readonly 'credits.line.photoOn': { readonly author: string; readonly source: string }
  readonly 'credits.line.photoOnCcBy': { readonly author: string; readonly source: string }
  readonly 'credits.line.library': { readonly name: string; readonly licence: string }
  readonly 'credits.line.aiMadeByModel': { readonly model: string }
  readonly 'credits.line.artwork': {
    readonly title: string
    readonly artist: string
    readonly year: string
    readonly museum: string
  }
  readonly 'credits.line.drawing': { readonly name: string; readonly licence: string }
  readonly 'credits.source.libraryWork': { readonly name: string; readonly licence: string }
  readonly 'credits.source.ownPhotosUnder': { readonly licence: string }
  readonly 'credits.source.photoPlace': { readonly place: string }
  readonly 'credits.source.photoPlaceUnder': { readonly place: string; readonly licence: string }
}

/** One part of a credit line: a key, with its slots when it takes any. */
export type CreditPart = {
  readonly [K in CreditLineKey]: K extends keyof CreditLineSlots
    ? { readonly key: K; readonly slots: CreditLineSlots[K] }
    : { readonly key: K }
}[CreditLineKey]

/** A credit line: its parts in order, at least one. */
export type CreditLine = ReadonlyArray<CreditPart>

export const CREDIT_LINE_KEYS: ReadonlyArray<CreditLineKey> = /* @__PURE__ */ Object.keys(
  CREDIT_LINE_EN_GB,
).filter((key): key is CreditLineKey => Object.hasOwn(CREDIT_LINE_EN_GB, key))

/** The most parts a line holds: a base, a disclosure, and room for one more. */
export const CREDIT_LINE_MAX_PARTS = 4

/** The longest slot text a line carries; a photo's author is at most 120, a source 80. */
export const CREDIT_SLOT_MAX = 200

const SEPARATOR = ' · '

/** The slot names of each templated key; a test holds them to the English templates' placeholders. */
const SLOT_NAMES: Readonly<Partial<Record<CreditLineKey, ReadonlyArray<string>>>> = {
  'credits.line.photo': ['author'],
  'credits.line.photoCcBy': ['author'],
  'credits.line.photoOn': ['author', 'source'],
  'credits.line.photoOnCcBy': ['author', 'source'],
  'credits.line.library': ['name', 'licence'],
  'credits.line.aiMadeByModel': ['model'],
  'credits.line.artwork': ['title', 'artist', 'year', 'museum'],
  'credits.line.drawing': ['name', 'licence'],
  'credits.source.libraryWork': ['name', 'licence'],
  'credits.source.ownPhotosUnder': ['licence'],
  'credits.source.photoPlace': ['place'],
  'credits.source.photoPlaceUnder': ['place', 'licence'],
} satisfies { readonly [K in keyof CreditLineSlots]: ReadonlyArray<keyof CreditLineSlots[K]> }

const slotNames = (key: CreditLineKey): ReadonlyArray<string> => SLOT_NAMES[key] ?? []

const isSlotText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= CREDIT_SLOT_MAX

/** A part as sent or stored: a catalogue key, with exactly the slots it names, each a short text; nothing else. */
const isCreditPart = (value: unknown): value is CreditPart => {
  if (!isPlainObject(value) || !isOneOf(CREDIT_LINE_KEYS, value.key)) return false
  const names = slotNames(value.key)
  const fields = Object.keys(value).length
  if (names.length === 0) return fields === 1
  const slots = value.slots
  return (
    fields === 2 &&
    isPlainObject(slots) &&
    Object.keys(slots).length === names.length &&
    names.every((name) => isSlotText(slots[name]))
  )
}

/** One part in English, from the catalogue's source words. */
const englishPart = (part: CreditPart): string =>
  MessageFormat.format(
    CREDIT_LINE_EN_GB[part.key],
    'slots' in part ? part.slots : {},
    Locale.source,
  )

const parse = (value: unknown): CreditLine | null => {
  if (!Array.isArray(value) || value.length === 0 || value.length > CREDIT_LINE_MAX_PARTS) {
    return null
  }
  return value.every(isCreditPart) ? value : null
}

export const CreditLine = {
  /** The line worded by a reader's catalogue (`render`), a part it cannot word in English, joined by " · ". */
  say: (line: CreditLine, render: (part: CreditPart) => string | undefined): string =>
    line.map((part) => render(part) ?? englishPart(part)).join(SEPARATOR),

  /** The finished English line, written beside the keys for a client on an older bundle. */
  english: (line: CreditLine): string => line.map(englishPart).join(SEPARATOR),

  /** A stored or sent line read back, or null when it is not one (an unknown key, a slot missing or extra). */
  parse,

  /** The wire and snapshot codec of a line beside its legacy string (`Codec.optional(Codec.nullable(CreditLine.codec))`). */
  codec: /* @__PURE__ */ Codec.parsed(parse, 'a credit line'),

  /** The slot names a key takes, for tests and gates. */
  slotNames,
} as const
