import { describe, expect, it } from 'vitest'
import { drawn } from '../listening/drawn.fixture'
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
const begun = { ...CastingWork.none, questions: QUESTIONS }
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
    heard: { ...heard, likeness: 0.3, change, print: printFor((made += 1)) },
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
  weights: JudgeWeights.of(null, 'sound'),
  pooled: new Set(pooled),
})
const none = CastingVerdict.none

describe('the first shortlist', () => {
  it('holds ten that differ, two of an idea at most, and says why every other is left out', () => {
    const takes = all()

    const { result } = CastingVerdict.afterHearing(heard(takes), none)

    expect(result.shortlist).toHaveLength(10)
    expect(result.good).toBe(48)
    expect(Object.keys(result.left)).toHaveLength(38)
    const ideas = result.shortlist.map((one) => one.take.slice(0, 2))
    expect(ideas.every((one) => ideas.filter((other) => other === one).length <= 2)).toBe(true)
  })

  it('is never filled up with what is not good enough, and names what those missed', () => {
    const takes = all(eight, (id) => (id.startsWith('1a') ? 0.9 : 0.2))

    const { result } = CastingVerdict.afterHearing(heard(takes), none)

    expect(result.shortlist.map((one) => one.take.slice(0, 2))).toEqual(['1a', '1a'])
    expect(result.left['1b-1']).toMatch(/^not good enough, least of all at: Is it (dry|heavy)\?$/)
  })

  it('says of one that meets every question and is still too little that it is unlike what was asked', () => {
    const one = take('1a-1', 0.8)
    const unlike = { ...one, heard: one.heard && { ...one.heard, likeness: 0.05 } }

    const { result } = CastingVerdict.afterHearing(heard([unlike]), none)

    expect(result).toMatchObject({ shortlist: [], good: 0 })
    expect(result.left['1a-1']).toMatch(/^not good enough: too little like what was asked/)
  })

  it('keeps what a person put in the pool, however it was judged', () => {
    const takes = all(eight, (id) => (id === '1h-6' ? 0.1 : 0.9))

    const { result } = CastingVerdict.afterHearing(heard(takes, eight, ['1h-6.wav']), none)

    expect(result.shortlist.map((one) => one.take)).toContain('1h-6')
    expect(result.shortlist).toHaveLength(10)
  })

  it('says of each why it stands there', () => {
    const [first] = CastingVerdict.afterHearing(heard([take('1a-1', 0.95, { heavy: 0.7 })]), none)
      .result.shortlist

    expect(first).toMatchObject({
      rank: 1,
      best: [
        { ask: 'Is it dry?', wants: 'yes' },
        { ask: 'Is there a voice?', wants: 'no' },
      ],
      worst: { ask: 'Is it heavy?', wants: 'yes' },
    })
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

    const { goOn } = CastingVerdict.afterHearing(heard(takes), none)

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
    const first = CastingVerdict.afterHearing(heard(before), none)
    return CastingVerdict.afterHearing(
      heard([...before, ...all(second, fits)], second),
      first.result,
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

/**
 * What the counting judge gave sounds that were made for their brief: over 29 briefs their scores lay round 1.467, a
 * brief 0.062 beside that and a take 0.068 beside its brief. The line of good enough lies in the middle of them.
 */
describe('a casting of fair takes', () => {
  const [FAIR, OF_A_BRIEF, OF_A_TAKE] = [1.467, 0.062, 0.068]
  const weights = JudgeWeights.of('counting-judge', 'sound')

  const cast = (seed: number, brief: number) => {
    const draw = drawn(seed)
    const beside = () => Array.from({ length: 12 }, draw).reduce((sum, one) => sum + one, 0) - 6
    const fair = (work: typeof eight) =>
      CastingWork.takesOf(CastingWork.passOf(work) ?? never()).map((id) => {
        const one = take(id, 0.6)
        const { likeness: _, ...said } = one.heard ?? never()
        const wanted = FAIR + brief * OF_A_BRIEF + beside() * OF_A_TAKE
        const fit = (0.6 + 0.6 + 0.9) / 3
        const likeness = (wanted - fit - weights.production * said.production) / weights.likeness
        return { ...one, heard: { ...said, likeness } }
      })
    const before = fair(eight)
    const first = CastingVerdict.afterHearing({ ...heard(before), weights }, none)
    const anew = CastingWork.begin(
      eight,
      'sound',
      first.goOn.map(({ id, name }) => idea(name, id)),
    )
    return CastingVerdict.afterHearing(
      { ...heard([...before, ...fair(anew)], anew), weights },
      first.result,
    )
  }

  it.each([
    ['whose brief is as others are', 0],
    ['whose brief the judge gives less than most', -1],
  ])('fills its ten in two passes and asks for no third, %s', (_, brief) => {
    const casts = Array.from({ length: 20 }, (_unused, seed) => cast(seed, brief))

    expect(casts.filter(({ result }) => result.shortlist.length < 10)).toEqual([])
    expect(casts.filter(({ goOn }) => goOn.length > 0)).toEqual([])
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
    const { result } = CastingVerdict.afterHearing(heard(all()), none)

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
