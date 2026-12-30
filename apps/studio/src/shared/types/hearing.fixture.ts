import type { AudioJudgeTask, HeardTake } from './audioJudge'

/** A print of 512 signed bytes, each what `at` says of its place. */
export const printOf = (at: (index: number) => number): string =>
  btoa(String.fromCharCode(...Array.from({ length: 512 }, (_, index) => at(index) & 0xff)))

/** A take of a hearing that asked for nothing beyond answers. */
export const heardTake = (id: string, answers: HeardTake['answers']): HeardTake => ({
  id,
  answers,
  likeness: null,
  production: 6,
  enjoyment: 6,
  print: printOf(() => 1),
  heard: null,
  change: null,
  measured: null,
})

export const HARBOUR_HEARING: Omit<AudioJudgeTask, 'kind' | 'takes'> = {
  subject: 'sound',
  brief: 'Harbour Lights: a crate is set down on the quay.',
  questions: [
    { id: 'dry-knock', ask: 'Is it a dry knock on wood?', wants: 'yes' },
    { id: 'voice', ask: 'Is there a voice?', wants: 'no' },
  ],
  captions: ['a dry knock on wood'],
  notes: 0,
}
