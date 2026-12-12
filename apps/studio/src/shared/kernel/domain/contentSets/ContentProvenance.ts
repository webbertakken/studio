/**
 * A content set's provenance and the credit line players see
 * (docs/specs/015-studio/content-sets.md#provenance-and-credit-line). The line is derived, never
 * typed: Grok's brand guidelines ask that Grok be credited by name (`credits.line.grok`) wherever a Grok image is published,
 * and EU AI Act Art. 50(4) asks that AI-made or AI-edited images be disclosed. The content type's
 * `ProvenancePolicy` names the models that may edit its content and the words its line uses.
 */

import { isPlainObject } from '../../fabric/codec/Decoder'
import { isOneOf } from '../../fabric/patterns/isOneOf'
import { CreditLine, type CreditLineKey, type CreditLineSlots, type CreditPart } from './CreditLine'

/** A credit as a published piece carries it: the English line beside its keys (#5422). */
export type CreditedLine = {
  readonly credit: string | null
  readonly creditLine: CreditLine | null
}

/**
 * Where a set's content came from: a real photo, a model (the studio's local models, FLUX, Grok), a
 * third-party library work under its licence (flag-icons), or a work the studio invented (logos).
 */
export const BASE_SOURCES = ['photo', 'localModel', 'flux', 'grok', 'library', 'invented'] as const
export type BaseSource = (typeof BASE_SOURCES)[number]

/** Licences a real photo may carry. */
export const PHOTO_LICENCES = [
  'own',
  'cc0',
  'public-domain',
  'cc-by',
  'pexels',
  'unsplash',
] as const
export type PhotoLicence = (typeof PHOTO_LICENCES)[number]

export const PHOTO_AUTHOR_MAX = 120
export const PHOTO_SOURCE_MAX = 80
export const PHOTO_URL_MAX = 500
export const LIBRARY_NAME_MAX = 80
export const LIBRARY_LICENCE_MAX = 40

/** Who took a real photo, where it was found and under which licence. */
export type PhotoCredit = {
  readonly author: string
  /** Where it was found, such as "Wikimedia Commons"; null only for an own photo. */
  readonly source: string | null
  readonly licence: PhotoLicence
  /** The photo's page (https); null only for an own photo. */
  readonly url: string | null
}

/** A third-party work a game draws with, credited as its licence asks. */
export type LibraryCredit = {
  readonly name: string
  /** Who made it, as its licence names them. */
  readonly author: string
  readonly licence: string
  /** Where it is published (https). */
  readonly url: string
}

export type ContentProvenance<TEditModel extends string = string> = {
  readonly baseSource: BaseSource
  /** The AI models that edited the content, no repeats. */
  readonly editModels: ReadonlyArray<TEditModel>
  /** For a `photo` base only, and required for it. */
  readonly photo: PhotoCredit | null
  /** For a `library` base only, and required for it. */
  readonly library: LibraryCredit | null
}

/** A credit line key that takes no slots: what a content type's disclosure words may name. */
export type CreditPhraseKey = Exclude<CreditLineKey, keyof CreditLineSlots>

/** A slotless key as a part. */
const phrasePart = (key: CreditPhraseKey): CreditPart => ({ key })

/** What a content type allows and says about its provenance. */
export type ProvenancePolicy<TEditModel extends string = string> = {
  /** The models that may edit the content, by studio registry id, with their names for people. */
  readonly editModels: Readonly<Record<TEditModel, string>>
  /** The fewest edit models a record names. */
  readonly minEditModels: number
  /** The base sources the content type takes, from `BASE_SOURCES`. */
  readonly baseSources: ReadonlyArray<BaseSource>
  /** Its disclosure words, as keys of the `credits` catalogue (`credits.line.*`); null when no model edits it. */
  readonly phrases: {
    /** What the edits made, such as `credits.line.aiDifferences`. */
    readonly edited: CreditPhraseKey
    /** A model-made picture with its edits, such as `credits.line.aiPictureAndDifferences`. */
    readonly pictureAndEdited: CreditPhraseKey
  } | null
}

export type ProvenanceRejection =
  | 'malformed'
  | 'unknown-base-source'
  | 'base-source-not-allowed'
  | 'no-edit-models'
  | 'unknown-edit-model'
  | 'repeated-edit-model'
  | 'photo-required'
  | 'photo-not-allowed'
  | 'photo-author-invalid'
  | 'photo-source-invalid'
  | 'unknown-photo-licence'
  | 'photo-url-invalid'
  | 'library-required'
  | 'library-not-allowed'
  | 'library-invalid'

export type ProvenanceValidation<TEditModel extends string = string> =
  | { readonly ok: true; readonly provenance: ContentProvenance<TEditModel> }
  | { readonly ok: false; readonly rejection: ProvenanceRejection }

const refuse = (rejection: ProvenanceRejection): { ok: false; rejection: ProvenanceRejection } => ({
  ok: false,
  rejection,
})

const includes = <T extends string>(list: ReadonlyArray<T>, value: unknown): value is T =>
  isOneOf(list, value)

const text = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : null
}

const isHttpsUrl = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > PHOTO_URL_MAX) return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

const validatePhoto = (
  value: unknown,
): { ok: true; photo: PhotoCredit } | { ok: false; rejection: ProvenanceRejection } => {
  if (!isPlainObject(value)) return refuse('photo-required')
  const author = text(value.author, PHOTO_AUTHOR_MAX)
  if (author === null) return refuse('photo-author-invalid')
  const { licence } = value
  if (!includes(PHOTO_LICENCES, licence)) return refuse('unknown-photo-licence')
  const own = licence === 'own'
  const source = value.source == null && own ? null : text(value.source, PHOTO_SOURCE_MAX)
  if (source === null && !own) return refuse('photo-source-invalid')
  let url: string | null = null
  if (value.url != null) {
    if (!isHttpsUrl(value.url)) return refuse('photo-url-invalid')
    url = value.url
  } else if (!own) {
    return refuse('photo-url-invalid')
  }
  return { ok: true, photo: { author, source, licence, url } }
}

const validateLibrary = (value: unknown): LibraryCredit | null => {
  if (!isPlainObject(value)) return null
  const name = text(value.name, LIBRARY_NAME_MAX)
  const author = text(value.author, PHOTO_AUTHOR_MAX)
  const licence = text(value.licence, LIBRARY_LICENCE_MAX)
  if (name === null || author === null || licence === null || !isHttpsUrl(value.url)) return null
  return { name, author, licence, url: value.url }
}

/** The photo's part of the line: the author and where it was found, CC BY's licence notice. */
const photoPart = (photo: PhotoCredit): CreditPart => {
  const ccBy = photo.licence === 'cc-by'
  if (photo.source === null) {
    const key = ccBy ? 'credits.line.photoCcBy' : 'credits.line.photo'
    return { key, slots: { author: photo.author } }
  }
  const key = ccBy ? 'credits.line.photoOnCcBy' : 'credits.line.photoOn'
  return { key, slots: { author: photo.author, source: photo.source } }
}

const editModelsOf = <TEditModel extends string>(
  policy: ProvenancePolicy<TEditModel>,
): TEditModel[] =>
  Object.keys(policy.editModels).filter((model): model is TEditModel => model in policy.editModels)

export const ContentProvenance = {
  /** The content type's edit models, in its declared order. */
  editModels: editModelsOf,

  /** A provenance record from the wire, or the named reason it is refused. */
  validate: <TEditModel extends string>(
    input: unknown,
    policy: ProvenancePolicy<TEditModel>,
  ): ProvenanceValidation<TEditModel> => {
    if (!isPlainObject(input) || !Array.isArray(input.editModels)) return refuse('malformed')
    const { baseSource } = input
    if (!includes(BASE_SOURCES, baseSource)) return refuse('unknown-base-source')
    if (!policy.baseSources.includes(baseSource)) return refuse('base-source-not-allowed')
    const editModels: unknown[] = input.editModels
    if (editModels.length < policy.minEditModels) return refuse('no-edit-models')
    const known = editModelsOf(policy)
    if (!editModels.every((model) => includes(known, model))) return refuse('unknown-edit-model')
    if (new Set(editModels).size !== editModels.length) return refuse('repeated-edit-model')
    const models = editModels.filter((model) => includes(known, model))
    if (baseSource !== 'photo' && input.photo != null) return refuse('photo-not-allowed')
    if (baseSource !== 'library' && input.library != null) return refuse('library-not-allowed')
    if (baseSource === 'library') {
      if (input.library == null) return refuse('library-required')
      const library = validateLibrary(input.library)
      if (library === null) return refuse('library-invalid')
      return { ok: true, provenance: { baseSource, editModels: models, photo: null, library } }
    }
    if (baseSource !== 'photo') {
      return {
        ok: true,
        provenance: { baseSource, editModels: models, photo: null, library: null },
      }
    }
    const photo = validatePhoto(input.photo)
    if (!photo.ok) return refuse(photo.rejection)
    return {
      ok: true,
      provenance: { baseSource, editModels: models, photo: photo.photo, library: null },
    }
  },

  /**
   * The line players see with the content, as `credits` catalogue keys, or null for a set without provenance or with
   * nothing to credit (#5422). Grok is credited
   * by name; an AI picture or AI edits are disclosed in the content type's words; a real photo
   * credits its author; a library work its name and licence; an invented work the studio.
   */
  creditLine: <TEditModel extends string>(
    provenance: ContentProvenance<TEditModel> | null | undefined,
    policy: ProvenancePolicy<TEditModel>,
  ): CreditLine | null => {
    if (provenance == null) return null
    // The content type's disclosure words when a model edited it; a type no model edits names none.
    const edits = provenance.editModels.length > 0 ? policy.phrases : null
    const parts: CreditPart[] = []
    const disclose = (key: CreditPhraseKey): void => {
      parts.push(phrasePart(key))
    }
    switch (provenance.baseSource) {
      case 'grok':
        disclose('credits.line.grok')
        if (edits) disclose(edits.edited)
        break
      case 'flux':
      case 'localModel':
        disclose(edits ? edits.pictureAndEdited : 'credits.line.aiPicture')
        break
      case 'photo':
        if (provenance.photo) parts.push(photoPart(provenance.photo))
        if (edits) disclose(edits.edited)
        break
      case 'library':
        if (provenance.library) {
          const { name, licence } = provenance.library
          parts.push({ key: 'credits.line.library', slots: { name, licence } })
        }
        if (edits) disclose(edits.edited)
        break
      case 'invented':
        disclose('credits.line.invented')
        if (edits) disclose(edits.edited)
        break
    }
    return parts.length === 0 ? null : parts
  },

  /**
   * The credit a published piece carries: its keyed line, and the same line in English beside it for a client on an
   * older bundle (#5422); both null for a set without provenance.
   */
  credited: <TEditModel extends string>(
    provenance: ContentProvenance<TEditModel> | null | undefined,
    policy: ProvenancePolicy<TEditModel>,
  ): CreditedLine => {
    const creditLine = ContentProvenance.creditLine(provenance, policy)
    return { credit: creditLine === null ? null : CreditLine.english(creditLine), creditLine }
  },

  /** An edit model's name for people, such as "FLUX 3 Image". */
  editModelName: <TEditModel extends string>(
    model: TEditModel,
    policy: ProvenancePolicy<TEditModel>,
  ): string => policy.editModels[model],
} as const
