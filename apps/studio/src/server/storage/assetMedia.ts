/**
 * What an asset may be (docs/specs/003-system-architecture/public-api.md, "Asset files"): the media the studio makes
 * and uses. A file's extension and first bytes decide what it is kept and served as, never the type its sender names.
 */
import { fail, ok, PictureFormat, type Result } from '../../shared/kernel'
import { MODEL_CONVERSION_EXTENSION } from '../../shared/types/modelConversion'
import { SVG_EXTENSION, SvgDrawing } from '../../shared/types/svgDrawing'

/** Bytes a browser saves and never shows. */
const OPAQUE_BYTES = 'application/octet-stream'

type Medium = {
  readonly contentType: string
  /** Why these bytes are not this medium, or null when they are. */
  readonly refusal: (bytes: Uint8Array) => string | null
}

const holdsText = (bytes: Uint8Array, text: string, offset = 0): boolean =>
  new TextEncoder().encode(text).every((byte, index) => bytes[offset + index] === byte)

const medium = (
  name: string,
  contentType: string,
  recognises: (bytes: Uint8Array) => boolean,
): Medium => ({
  contentType,
  refusal: (bytes) => (recognises(bytes) ? null : `the file is not a ${name}`),
})

const picture = (format: PictureFormat): Medium =>
  medium(
    format,
    PictureFormat.contentTypeOf(format),
    (bytes) => PictureFormat.sniff(bytes) === format,
  )

/** An MPEG audio frame: eleven set bits, then a layer (none is AAC). */
const startsWithMpegFrame = ([first = 0, second = 0]: Uint8Array): boolean =>
  first === 0xff && (second & 0xe0) === 0xe0 && (second & 0x06) !== 0

const EBML = [0x1a, 0x45, 0xdf, 0xa3]

const MEDIA: ReadonlyMap<string, Medium> = new Map([
  ['webp', picture('webp')],
  ['png', picture('png')],
  ['jpg', picture('jpeg')],
  ['jpeg', picture('jpeg')],
  ['gif', medium('gif', 'image/gif', (bytes) => holdsText(bytes, 'GIF8'))],
  [
    'wav',
    medium('wav', 'audio/wav', (bytes) => holdsText(bytes, 'RIFF') && holdsText(bytes, 'WAVE', 8)),
  ],
  [
    'mp3',
    medium('mp3', 'audio/mpeg', (bytes) => holdsText(bytes, 'ID3') || startsWithMpegFrame(bytes)),
  ],
  ['flac', medium('flac', 'audio/flac', (bytes) => holdsText(bytes, 'fLaC'))],
  ['ogg', medium('ogg', 'audio/ogg', (bytes) => holdsText(bytes, 'OggS'))],
  ['mp4', medium('mp4', 'video/mp4', (bytes) => holdsText(bytes, 'ftyp', 4))],
  [
    'webm',
    medium('webm', 'video/webm', (bytes) => EBML.every((byte, index) => bytes[index] === byte)),
  ],
  ['glb', medium('glb', 'model/gltf-binary', (bytes) => holdsText(bytes, 'glTF'))],
  // ONNX has no signature of its own, and is only ever saved.
  [MODEL_CONVERSION_EXTENSION, { contentType: OPAQUE_BYTES, refusal: () => null }],
])

/** A drawing is a document, so it is kept as opaque bytes: only a route that knows it for a drawing names it one. */
const DRAWING: Medium = {
  contentType: OPAQUE_BYTES,
  refusal: (bytes) => {
    const reason = SvgDrawing.refusal(new TextDecoder().decode(bytes))
    return reason === null ? null : `drawing: ${reason}`
  },
}

const SERVED_TYPES: ReadonlySet<string> = new Set(
  [...MEDIA.values()].map((each) => each.contentType),
)

/** A file on its way into storage: its kind folder, its extension in lower case, and its bytes. */
export type IncomingFile = {
  readonly type: string
  readonly ext: string
  readonly data: ArrayBuffer
}

export const AssetMedia = {
  /** The type `file` is stored as, or why the studio does not keep it. A drawing is kept among the drawings only. */
  contentTypeOf: ({ type, ext, data }: IncomingFile): Result<string, string> => {
    const isDrawing = ext === SVG_EXTENSION && type === SVG_EXTENSION
    const found = isDrawing ? DRAWING : MEDIA.get(ext)
    if (found === undefined)
      return fail(`the studio keeps no ${ext} files here, only ${[...MEDIA.keys()].join(', ')}`)
    const refusal = found.refusal(new Uint8Array(data))
    return refusal === null ? ok(found.contentType) : fail(refusal)
  },

  /** The type a stored file is served as: the one it was stored with when the studio keeps it, else opaque bytes. */
  servedTypeOf: (object: Pick<R2Object, 'httpMetadata'>): string => {
    const stored = object.httpMetadata?.contentType?.split(';')[0]?.trim().toLowerCase()
    return stored !== undefined && SERVED_TYPES.has(stored) ? stored : OPAQUE_BYTES
  },
} as const
