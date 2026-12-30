// The benchmark in plain words: nobody has to know what an interval, a suite or a correlation is.
import type { BenchTest, Mark, Rule } from '../../../../shared/listening/benchmarkReading'
import type { BenchedJudge } from '../../../../shared/listening/judgeBenchmark'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'

type TestWords = { readonly name: string; readonly asks: Readonly<Record<JudgeSubject, string>> }

const PEOPLE: TestWords = {
  name: 'What ten people said',
  asks: {
    sound: 'Do its marks run like those of ten listeners?',
    music: 'Do its marks run like those of ten listeners?',
  },
}

const TESTS: Readonly<Record<string, TestWords>> = {
  webber: {
    name: 'The owner’s own ears',
    asks: {
      sound: 'Which of these sounds did the owner take? A judge only filters; the owner chooses.',
      music: 'Which of these songs did the owner take? A judge only filters; the owner chooses.',
    },
  },
  'right-place': {
    name: 'The right place',
    asks: {
      sound: 'Which sounds were made for this moment, and which for another?',
      music: 'Which songs belong to this place, and which to another?',
    },
  },
  'planted-faults': {
    name: 'A spoiled take',
    asks: {
      sound: 'One sound twice, once spoiled on purpose. Which one is whole?',
      music: 'One song twice, once spoiled on purpose. Which one is whole?',
    },
  },
  'wrong-words': {
    name: 'The right words',
    asks: {
      sound: 'One sound, beside its own words and those of another. Which are its own?',
      music: 'One song, beside its own words and those of another. Which are its own?',
    },
  },
  'people-votes': {
    name: 'A stranger’s vote',
    asks: {
      sound: 'Of two sounds, which one did a stranger choose?',
      music: 'Of two songs, which one did a stranger choose?',
    },
  },
  'people-sound': PEOPLE,
  'people-music': PEOPLE,
}

export const testWords = (test: string, subject: JudgeSubject) => {
  const known = TESTS[test]
  return known === undefined
    ? { name: test.replaceAll('-', ' '), asks: '' }
    : { name: known.name, asks: known.asks[subject] }
}

/** Its name without its size and its parts: "Counting judge (CLAP2)" is the counting judge. */
export const shortName = ({ label }: BenchedJudge): string => label.replace(/ (?:\(|\d+B).*$/, '')

/** Its name within a sentence: "the counting judge", and "Gull". */
export const nameInSentence = (judge: BenchedJudge): string => {
  const name = shortName(judge)
  return /^[A-Z][a-z]+(?: [a-z]+)+$/.test(name)
    ? `the ${name.charAt(0).toLowerCase()}${name.slice(1)}`
    : name
}

export const TASK_WORDS: Readonly<Record<JudgeSubject, string>> = {
  sound: 'sounds',
  music: 'songs',
}

const RULES: Readonly<Record<Rule, string>> = {
  length: 'taking the longest',
  dullness: 'taking the dullest',
}
/** What a rule that hears nothing gets right, beside how many cases there are. */
export const casesWords = ({ cases, rule }: BenchTest): string =>
  `${cases} cases${rule === null ? '' : `. Without listening, by ${RULES[rule.id]}: ${rule.right} of 10`}`

const ALIKE = ['not alike', 'hardly alike', 'somewhat alike', 'much alike', 'nearly the same']

/** So many right of ten, or how far its marks run like those of people. */
export const markWords = (mark: Mark, measure: BenchTest['measure']): string => {
  if (measure === 'alike') {
    const middle = (mark.low + mark.high) / 2
    return ALIKE[Math.min(4, Math.max(0, Math.floor((middle - 5) / 1.25) + 1))] ?? ''
  }
  return mark.low === mark.high ? `${mark.low} of 10` : `${mark.low} to ${mark.high} of 10`
}

/** Fewer than so many are named beside the number, as they are why it is so wide. */
const FEW = 12

/** What a reader has to know before he trusts the number; empty when he may. */
export const cautionWords = ({ sure, heard, of }: Mark): string =>
  [
    sure === 'luck' ? 'may be luck' : '',
    heard < of ? `heard ${heard} of ${of}` : heard < FEW ? `${heard} cases` : '',
  ]
    .filter((words) => words !== '')
    .join(', ')

const seconds = (value: number): string =>
  value < 90 ? `${Math.max(1, Math.round(value))} s` : `${Math.round(value / 60)} min`

const NEAR = 24

export const timeWords = (judge: BenchedJudge, subject: JudgeSubject): string => {
  const [timed] = judge.timings
    .filter(({ task }) => task === subject)
    .toSorted((one, other) => Math.abs(one.takes - NEAR) - Math.abs(other.takes - NEAR))
  if (timed === undefined) return 'Not measured'
  const start = judge.loadSeconds == null ? '' : `, and ${seconds(judge.loadSeconds)} to start`
  return `${timed.takes} ${TASK_WORDS[subject]} in ${seconds(timed.seconds)}${start}`
}

/** What a card must have free, or, where only that was measured, what the judge itself takes of it. */
export const memoryWords = ({ memoryGib }: BenchedJudge): string => {
  if (memoryGib === null) return 'Not measured'
  return memoryGib.free == null
    ? `${memoryGib.peak} GB for its own work; the card needs more free`
    : `${memoryGib.free} GB free on the card`
}
