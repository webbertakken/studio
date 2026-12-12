// The jsquash decoders answer the DOM's ImageData, which the Worker types do not declare; this is the part
// the studio reads (server/shared/codecs/imageDecode.ts).
interface ImageData {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray
  readonly colorSpace: 'srgb' | 'display-p3'
}
