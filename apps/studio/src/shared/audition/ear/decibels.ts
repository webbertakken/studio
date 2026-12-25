/** Amplitudes and decibels; silence is -120 dB, so no reading is ever minus infinity. */
export const SILENCE_DB = -120

const ofAmplitude = (amplitude: number): number =>
  Math.max(SILENCE_DB, 20 * Math.log10(Math.max(1e-6, amplitude)))

const ofPower = (power: number): number =>
  Math.max(SILENCE_DB, 10 * Math.log10(Math.max(1e-12, power)))

const toAmplitude = (decibels: number): number => 10 ** (decibels / 20)

export const Decibels = { ofAmplitude, ofPower, toAmplitude } as const
