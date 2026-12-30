import { describe, expect, it } from 'vitest'
import { JudgeWeights } from '../listening/judgeWeights'
import { heardTake, printOf } from '../types/hearing.fixture'
import { CastingVerdict, type StandingTake } from './castingVerdict'
import { CastingWork } from './castingWork'

const idea = (name: string, from: string | null = null) => ({
  name,
  prompt: `${name} on a wet plank. TrackType: SFX`,
  from,
})
const QUESTIONS = [
  { id: 'q1', ask: 'Is it dry?', wants: 'yes' as const },
  { id: 'q2', ask: 'Is it heavy?', wants: 'yes' as const },
  { id: 'q3', ask: 'Is there a voice?', wants: 'no' as const },
]
const begun = { ...CastingWork.none, questions: QUESTIONS, silence: { q1: 0, q2: 0, q3: 0 } }
const eight = CastingWork.begin(
  begun,
  'sound',
  ['Knot', 'Rope', 'Plank', 'Hook', 'Chain', 'Crate', 'Oar', 'Sail'].map((name) => idea(name)),
)

/** A print that no other number gives. */
const printFor = (seed: number) =>
  printOf((index) => Math.round(127 * Math.sin((index + 1) * (seed + 1) * 12.9898)))

let made = 0
const take = (
  id: string,
  dry: number,
  { heavy = dry, change = null }: { heavy?: number; change?: string | null } = {},
): StandingTake => {
  const { id: _, ...heard } = heardTake(id, { q1: dry, q2: heavy, q3: 0.1 })
  return {
    id,
    idea: id.split('-')[0] ?? '',
    file: `${id}.wav`,
    heard: { ...heard, change, print: printFor((made += 1)) },
  }
}
const all = (work = eight, fits: (id: string) => number = () => 0.9) =>
  CastingWork.takesOf(CastingWork.passOf(work) ?? never()).map((id) => take(id, fits(id)))
const never = (): never => {
  throw new Error('no pass')
}
const heard = (takes: readonly StandingTake[], work = eight, pooled: readonly string[] = []) => ({
  subject: 'sound' as const,
  work,
  takes,
  weights: JudgeWeights.even,
  pooled: new Set(pooled),
})
const none = CastingVerdict.none

describe('the first shortlist', () => {
  it('holds ten that differ, two of an idea at most, and says why every other is left out', () => {
    const takes = all()

    const { result } = CastingVerdict.afterHearing(heard(takes), none) ?? never()

    expect(result.shortlist).toHaveLength(10)
    expect(result.good).toBe(48)
    expect(Object.keys(result.left)).toHaveLength(38)
    const ideas = result.shortlist.map((one) => one.take.slice(0, 2))
    expect(ideas.every((one) => ideas.filter((other) => other === one).length <= 2)).toBe(true)
  })

  it('is never filled up with what is not good enough, and names what those missed', () => {
    const takes = all(eight, (id) => (id.startsWith('1a') ? 0.9 : 0.2))

    const { result } = CastingVerdict.afterHearing(heard(takes), none) ?? never()

    expect(result.shortlist.map((one) => one.take.slice(0, 2))).toEqual(['1a', '1a'])
    expect(result.left['1b-1']).toMatch(/^not good enough, least of all at: Is it (dry|heavy)\?$/)
  })

  it('keeps what a person put in the pool, however it was judged', () => {
    const takes = all(eight, (id) => (id === '1h-6' ? 0.1 : 0.9))

    const { result } =
      CastingVerdict.afterHearing(heard(takes, eight, ['1h-6.wav']), none) ?? never()

    expect(result.shortlist.map((one) => one.take)).toContain('1h-6')
    expect(result.shortlist).toHaveLength(10)
  })

  it('says of each why it stands there', () => {
    const [first] = (
      CastingVerdict.afterHearing(heard([take('1a-1', 0.95, { heavy: 0.7 })]), none) ?? never()
    ).result.shortlist

    expect(first).toMatchObject({
      rank: 1,
      best: [
        { ask: 'Is it dry?', wants: 'yes' },
        { ask: 'Is there a voice?', wants: 'no' },
      ],
      worst: { ask: 'Is it heavy?', wants: 'yes' },
    })
  })

  it('is none when the judge says yes to every question of silence', () => {
    const work = { ...eight, silence: { q1: 0.9, q2: 0.9, q3: 0.9 } }

    expect(CastingVerdict.afterHearing(heard(all(), work), none)).toBeNull()
  })
})

describe('what goes on', () => {
  it('is the two best ideas and the two best by their weakest questions, with what to keep and to repair', () => {
    const fits: Record<string, [number, number]> = {
      a: [1, 0.55],
      b: [0.98, 0.5],
      c: [0.6, 0.6],
      d: [0.58, 0.58],
    }
    const takes = Object.entries(fits).map(([letter, [dry, heavy]]) =>
      take(`1${letter}-1`, dry, { heavy, change: `Make ${letter} heavier.` }),
    )

    const { goOn } = CastingVerdict.afterHearing(heard(takes), none) ?? never()

    expect(goOn.map((one) => one.id)).toEqual(['1a', '1b', '1c', '1d'])
    expect(goOn[0]).toEqual({
      id: '1a',
      name: 'Knot',
      prompt: 'Knot on a wet plank.',
      keep: ['Is it dry?', 'Is there a voice? (it must not be)'],
      repair: ['Is it heavy?'],
      notes: ['Make a heavier.'],
    })
  })

  const second = CastingWork.begin(eight, 'sound', [
    idea('Knot, wet', '1a'),
    idea('Rope, wet', '1b'),
  ])
  const after = (fits: (id: string) => number) => {
    const before = all(eight, fits)
    const first = CastingVerdict.afterHearing(heard(before), none) ?? never()
    return (
      CastingVerdict.afterHearing(heard([...before, ...all(second, fits)], second), first.result) ??
      never()
    )
  }

  it('is nothing more once ten good ones stand', () => {
    expect(after(() => 0.9).goOn).toEqual([])
  })

  it('is nothing more after a pass that lifted nothing', () => {
    expect(after(() => 0.2).goOn).toEqual([])
  })

  it('is a third pass while fewer than ten stand and the second lifted them, of ideas not written anew yet', () => {
    const { goOn, result } = after((id) => (id.startsWith('2') ? 0.9 : 0.2))

    expect(result.shortlist).toHaveLength(4)
    expect(goOn.map((one) => one.id)).not.toContain('1a')
    expect(
      goOn
        .slice(0, 2)
        .map((one) => one.id)
        .toSorted(),
    ).toEqual(['2a', '2b'])
  })
})

describe('takes nobody judged', () => {
  const unheard = CastingWork.takesOf(eight.passes[0] ?? never()).map((id) => ({
    ...take(id, 0),
    heard: null,
  }))

  it('stand in the order they were made: one of every idea first', () => {
    const { shortlist, good, left } = CastingVerdict.unjudged('sound', unheard, none)

    expect(good).toBeNull()
    expect(shortlist.map((one) => one.take)).toEqual([
      ...'abcdefgh'.split('').map((letter) => `1${letter}-1`),
      '1a-2',
      '1b-2',
    ])
    expect(Object.keys(left)).toHaveLength(38)
  })

  it('stand once when two are the same sound', () => {
    const twice = unheard.slice(0, 3).map((one) => ({ ...one, file: 'same.wav' }))

    expect(CastingVerdict.unjudged('sound', twice, none).shortlist.map((one) => one.take)).toEqual([
      '1a-1',
    ])
  })

  it('leave a shortlist that was judged before as it is', () => {
    const { result } = CastingVerdict.afterHearing(heard(all()), none) ?? never()

    const kept = CastingVerdict.unjudged('sound', [{ ...take('2a-1', 0), heard: null }], result)

    expect(kept.shortlist).toEqual(result.shortlist)
    expect(kept.left['2a-1']).toBe('nobody judged it')
  })
})

describe('the takes of a pass', () => {
  it('have a seed that a step taken again finds again, the same for an idea written anew', () => {
    const work = CastingWork.begin(eight, 'sound', [idea('Knot, wet', '1a')])
    const seed = (id: string) => CastingWork.takeOf(work, 'a-casting', id)?.seed

    expect(seed('1a-2')).toBe(seed('1a-2'))
    expect(seed('2a-2')).toBe(seed('1a-2'))
    expect(seed('1b-2')).not.toBe(seed('1a-2'))
    expect(CastingWork.takeOf(work, 'a-casting', '1a-2')?.name).toBe('Knot, try 2')
    expect(CastingWork.takeOf(work, 'a-casting', '9z-1')).toBeNull()
  })
})
