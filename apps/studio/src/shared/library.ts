// The Library (information-architecture.md, Library): every finished asset the team made, whoever made it and
// wherever it was made, read through one shape.
import { Codec, type Decoder } from './kernel'

export const LIBRARY_KINDS = ['picture', 'drawing', 'model', 'song', 'sound'] as const

/** What an asset is, as people read it: a picture, an SVG drawing, a 3D model, a song or a sound. */
export type LibraryKind = (typeof LIBRARY_KINDS)[number]

/** Who made an asset; an asset an app or a project's tool queued has no maker. */
export type LibraryMaker = {
  readonly id: string
  /** The member's name, else their e-mail's name (before the @). */
  readonly name: string
}

export type LibraryItem = {
  /** `<source>.<row id>`: the record the asset was made under. */
  readonly id: string
  readonly kind: LibraryKind
  /** A song's title, else the words it was made from; null when it was made from a picture alone. */
  readonly title: string | null
  readonly prompt: string | null
  readonly maker: LibraryMaker | null
  readonly project: string
  readonly model: string | null
  /** The machine that ran it, when a studio worker did. */
  readonly machine: string | null
  readonly madeAt: string
  /** The asset's name in the studio's storage (`<project>/<kind>/<id>`), as Review and deliveries name it. */
  readonly asset: string
  /** Where its file is served. */
  readonly file: string
  /** Where the picture that shows it is served (a model's picture, a song's cover); null when there is none. */
  readonly face: string | null
  /**
   * The size of the picture that shows it, where its record keeps one, so a tile can hold its place before it loads. A
   * picture's small version has the same proportions.
   */
  readonly width: number | null
  readonly height: number | null
  /**
   * No picture is kept of it yet: the browser that shows it first keeps one for the team, of a 3D model as its viewer
   * draws it, of a picture a small version.
   */
  readonly wantsPoster: boolean
}

export type LibraryPage = {
  readonly items: ReadonlyArray<LibraryItem>
  /** The cursor of the page after this one; null on the last page. */
  readonly next: string | null
}

/** Whether a picture is kept of an asset of `kind`: a 3D model has none itself, and a picture's own is large. */
export const takesPoster = (kind: LibraryKind): boolean => kind === 'model' || kind === 'picture'

/** The largest picture that is kept of an asset, in bytes. */
export const POSTER_MAX_BYTES = 1024 * 1024

/** How many items one page holds unless asked for fewer. */
export const LIBRARY_PAGE_SIZE = 60

const nullableText = Codec.nullable(Codec.string)
const nullableNumber = Codec.nullable(Codec.number)

export const decodeLibraryItem: Decoder<LibraryItem> = Codec.object({
  id: Codec.string,
  kind: Codec.oneOf(LIBRARY_KINDS),
  title: nullableText,
  prompt: nullableText,
  maker: Codec.nullable(Codec.object({ id: Codec.string, name: Codec.string })),
  project: Codec.string,
  model: nullableText,
  machine: nullableText,
  madeAt: Codec.string,
  asset: Codec.string,
  file: Codec.string,
  face: nullableText,
  width: nullableNumber,
  height: nullableNumber,
  wantsPoster: Codec.boolean,
})

export const decodeLibraryPage: Decoder<LibraryPage> = Codec.object({
  items: Codec.array(decodeLibraryItem),
  next: nullableText,
})
