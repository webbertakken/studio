import type { JudgeSubject } from '../../../../shared/types/audioJudge'

/** What the page calls a sound of a moment, or a song of a place, wherever it says the same of both. */
export type SubjectWords = {
  readonly one: string
  /** Where in the game it is heard. */
  readonly at: string
  /** All that a casting shows, as a number. */
  readonly all: string
  /** What a casting shows in the end. */
  readonly shows: string
  /** What a wish for all of them is for. */
  readonly wishForAll: string
  /** An example of a wish, and one that changes words. */
  readonly wish: string
  readonly otherWords: string
  /** What another casting brings, and what asks for it. */
  readonly anew: string
  readonly castAnew: string
}

export const SUBJECT_WORDS: Readonly<Record<JudgeSubject, SubjectWords>> = {
  sound: {
    one: 'sound',
    at: 'moment',
    all: 'ten',
    shows: 'the ten that fit best and differ',
    wishForAll: 'All ten',
    wish: 'drier, less metal',
    otherWords: 'make it wood, not glass',
    anew: 'Ten new ones',
    castAnew: 'Cast ten new ones',
  },
  music: {
    one: 'song',
    at: 'place',
    all: 'eight',
    shows: 'the eight that fit best, five of them in front',
    wishForAll: 'All songs here',
    wish: 'slower, no piano',
    otherWords: 'without the accordion',
    anew: 'New songs',
    castAnew: 'Cast new songs',
  },
}
