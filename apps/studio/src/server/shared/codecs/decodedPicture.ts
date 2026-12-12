/** A decoded picture: 8-bit RGBA, row by row. */
export type DecodedPicture = {
  readonly width: number
  readonly height: number
  readonly data: Uint8Array | Uint8ClampedArray
}
