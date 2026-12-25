/** A sound in memory: one channel of samples from -1 to 1 (docs/specs/010-audition/audition.md, Thirty that differ). */
export type Sound = {
  readonly rate: number
  readonly samples: Float32Array
}

const seconds = (sound: Sound): number => sound.samples.length / sound.rate

const slice = (sound: Sound, from: number, to: number): Sound => ({
  rate: sound.rate,
  samples: sound.samples.slice(Math.max(0, from), Math.max(0, to)),
})

const scaled = (sound: Sound, by: number): Sound => ({
  rate: sound.rate,
  samples: sound.samples.map((sample) => sample * by),
})

const peak = (sound: Sound): number =>
  sound.samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0)

export const Sound = { seconds, slice, scaled, peak } as const
