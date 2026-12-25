import { describe, expect, it } from 'vitest'
import { WavHeader } from './wavHeader'

type Said = {
  readonly rate?: number
  readonly channels?: number
  readonly claimed?: number
  readonly held?: number
  readonly before?: readonly number[]
}

const ascii = (text: string) => Array.from(text, (character) => character.charCodeAt(0))
const u16 = (value: number) => [value & 0xff, (value >>> 8) & 0xff]
const u32 = (value: number) => [...u16(value & 0xffff), ...u16(value >>> 16)]

/** A 16-bit WAV that says what it is told to, whatever it holds. */
const wav = ({ rate = 44_100, channels = 1, held = 100, claimed = held, before = [] }: Said) =>
  Uint8Array.from([
    ...ascii('RIFF'),
    ...u32(36 + before.length + held),
    ...ascii('WAVE'),
    ...before,
    ...ascii('fmt '),
    ...u32(16),
    ...u16(1),
    ...u16(channels),
    ...u32(rate),
    ...u32((rate * channels * 2) >>> 0),
    ...u16(channels * 2),
    ...u16(16),
    ...ascii('data'),
    ...u32(claimed),
    ...Array.from({ length: held }, () => 1),
  ])

const refusalOf = (said: Said): string | null => {
  const bytes = wav(said)
  const header = WavHeader.read(bytes)
  return header === null ? 'unread' : WavHeader.refusal(header, bytes.length)
}

describe("a WAV's header", () => {
  it('says what the sound is, and where its samples are', () => {
    expect(WavHeader.read(wav({ channels: 2, rate: 48_000 }))).toEqual({
      kind: 1,
      channels: 2,
      rate: 48_000,
      bits: 16,
      start: 44,
      bytes: 100,
    })
  })

  it('is found behind other chunks, those of an odd length too', () => {
    const before = [...ascii('LIST'), ...u32(3), 1, 2, 3, 0]
    expect(WavHeader.read(wav({ before }))).toMatchObject({ rate: 44_100, start: 56 })
  })

  it.each([
    ['another file', Uint8Array.from(ascii('RIFF....WEBPVP8 and what a picture holds after that'))],
    ['a file cut short', wav({}).subarray(0, 40)],
    ['words that only look like one', Uint8Array.from(ascii('RIFF....WAVE and the rest of it'))],
    ['no bytes', new Uint8Array()],
  ])('is not read from %s', (_what, bytes) => {
    expect(WavHeader.read(bytes)).toBeNull()
  })

  it.each([8_000, 44_100, 192_000])('may say %d samples a second', (rate) => {
    expect(refusalOf({ rate })).toBeNull()
  })

  it.each<[string, Said]>([
    ['ten samples a second', { rate: 10 }],
    ['two thousand million samples a second', { rate: 2_000_000_000 }],
    ['no channel', { channels: 0 }],
    ['nine channels', { channels: 9 }],
    ['more sound than the file holds', { claimed: 101 }],
  ])('claims what no recording has: %s', (_what, said) => {
    expect(refusalOf(said)).toMatch(/^it claims /)
  })
})
