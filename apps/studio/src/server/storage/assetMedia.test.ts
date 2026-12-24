import { describe, expect, it } from 'vitest'
import { AssetMedia } from './assetMedia'

const bytesOf = (...parts: (string | number)[]): ArrayBuffer =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === 'number' ? [part] : [...new TextEncoder().encode(part)],
    ),
  ).buffer

const PNG = bytesOf(0x89, 'PNG\r\n', 0x1a, '\n')

describe('AssetMedia', () => {
  it.each([
    ['webp', bytesOf('RIFF0000WEBP'), 'image/webp'],
    ['png', PNG, 'image/png'],
    ['jpg', bytesOf(0xff, 0xd8, 0xff), 'image/jpeg'],
    ['jpeg', bytesOf(0xff, 0xd8, 0xff), 'image/jpeg'],
    ['gif', bytesOf('GIF89a'), 'image/gif'],
    ['wav', bytesOf('RIFF0000WAVE'), 'audio/wav'],
    ['mp3', bytesOf('ID3'), 'audio/mpeg'],
    ['mp3', bytesOf(0xff, 0xfb), 'audio/mpeg'],
    ['ogg', bytesOf('OggS'), 'audio/ogg'],
    ['mp4', bytesOf(0, 0, 0, 32, 'ftypisom'), 'video/mp4'],
    ['webm', bytesOf(0x1a, 0x45, 0xdf, 0xa3), 'video/webm'],
    ['glb', bytesOf('glTF'), 'model/gltf-binary'],
    ['onnx', bytesOf(8), 'application/octet-stream'],
  ])('keeps a %s as what it is', (ext, data, contentType) => {
    expect(AssetMedia.contentTypeOf({ type: 'any', ext, data })).toEqual({
      ok: true,
      value: contentType,
    })
  })

  it.each(['webp', 'png', 'jpg', 'gif', 'wav', 'mp3', 'ogg', 'mp4', 'webm', 'glb'])(
    'refuses a page called %s',
    (ext) => {
      const read = AssetMedia.contentTypeOf({ type: 'any', ext, data: bytesOf('<!doctype html>') })

      expect(read.ok).toBe(false)
    },
  )

  it.each(['html', 'htm', 'js', 'xml', 'pdf', 'json', 'svg', ''])('keeps no .%s file', (ext) => {
    expect(AssetMedia.contentTypeOf({ type: 'any', ext, data: PNG })).toMatchObject({
      ok: false,
      violation: expect.stringContaining('only webp, png') as string,
    })
  })

  it.each([
    ['image/png', 'image/png'],
    ['Image/PNG; charset=utf-8', 'image/png'],
    ['image/svg+xml', 'application/octet-stream'],
    ['application/xhtml+xml', 'application/octet-stream'],
    [undefined, 'application/octet-stream'],
  ])('serves a file stored as %s as %s', (contentType, served) => {
    const httpMetadata = contentType === undefined ? {} : { contentType }

    expect(AssetMedia.servedTypeOf({ httpMetadata })).toBe(served)
  })
})
