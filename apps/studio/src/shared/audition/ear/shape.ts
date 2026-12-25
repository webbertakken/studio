import { Sound } from './sound'

/** The outline of a sound, to draw on its button: its loudest sample in each of `steps` equal parts, 0 to 1. */
const of = (sound: Sound, steps: number): readonly number[] => {
  const size = sound.samples.length / steps
  const peaks = Array.from({ length: steps }, (_, index) =>
    Sound.peak(Sound.slice(sound, Math.floor(index * size), Math.ceil((index + 1) * size))),
  )
  const most = Math.max(...peaks, 1e-6)
  return peaks.map((peak) => Math.round((peak / most) * 100) / 100)
}

export const Shape = { of } as const
