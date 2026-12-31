// Rules: castings.md, Sounds, and Going on by itself (the words of a casting).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { MINUTE_MS } from '../../../../shared/kernel'
import { runaInTests, type Told } from '../../../../test/worker/runa'
import { Castings } from './castings'
import { castingStudio } from './test/castingStudio'

let harbour: Awaited<ReturnType<typeof castingStudio>>
let game: string
let answers: (words: string) => string | null
const runa = runaInTests(({ messages }) => answers(messages.at(-1)?.content ?? ''))

const eight = (line: (nth: number) => string) =>
  Array.from({ length: 8 }, (_, index) => line(index + 1)).join('\n')

const wordsOf = ({ messages }: Told): string => messages.at(-1)?.content ?? ''
const isAnew = (words: string): boolean => words.includes('Mend the words')
const isQuestions = (words: string): boolean => words.includes('Begin each with YES:')

/** A writer that does as it is told. */
const writes = (words: string): string => {
  if (isQuestions(words))
    return [
      eight((nth) => `YES: Is it dry ${nth}?`),
      'NO: Is there a voice?',
      'NO: Is there music?',
      'SOUND: a dry knock on wood',
    ].join('\n')
  if (isAnew(words)) return '1 | hits a wet plank | hits a dry plank\nNAME: Drier knot'
  return eight((nth) => `${nth} | Knot ${nth} | Knot ${nth} hits a wet plank, close by.`)
}

const whole = (id: string) => harbour.whole(game, id)
const begin = async () => (await harbour.cast(game)).begun[0]?.id ?? ''

beforeAll(async () => {
  harbour = await castingStudio(runa.env)
  runa.knows((path, init) => harbour.studio.request(path, init))
})
afterAll(() => harbour.dispose())
beforeEach(async () => {
  game = (await harbour.game()).id
  runa.told.length = 0
  runa.goAway(false)
  answers = writes
})

describe('the writer of a casting', () => {
  it('is asked for the questions and the ideas at once, and at once for all that go on', async () => {
    const id = await begin()
    expect(runa.told).toHaveLength(2)
    expect(runa.told[0]).toMatchObject({ call: 'casting begins', until: null })
    expect(runa.told[0]?.about).toMatch(/^Harbour Lights, /u)
    await harbour.doJob(await harbour.toHearing(id))

    expect(runa.told).toHaveLength(6)
    expect(runa.told.slice(2).map(wordsOf).every(isAnew)).toBe(true)
    expect(wordsOf(runa.told[2]!)).toContain('Make it drier.')
    const { questions, passes } = await whole(id)
    expect(questions[0]).toEqual({ id: 'q1', ask: 'Is it dry 1?', wants: 'yes' })
    expect(passes[0]?.ideas[0]?.name).toBe('Knot 1')
    expect(passes[1]?.ideas).toHaveLength(4)
    expect(passes[1]?.ideas[0]).toMatchObject({
      id: '2a',
      name: 'Drier knot',
      from: '1a',
      prompt: expect.stringContaining('hits a dry plank') as string,
    })
    await harbour.stop(game, id)
  })

  it('reads the words of what he turned down, also once that left its place', async () => {
    const id = await begin()
    await harbour.doJob(await harbour.toHearing(id))
    const [first] = (await whole(id)).shortlist
    if (first === undefined) throw new Error('no shortlist')
    const refused = await harbour.audition.call(
      `/games/${game}/refusals/boat.docks/${first.file}`,
      {
        method: 'PUT',
        ...harbour.owner,
        body: '{}',
      },
    )
    expect(refused.status).toBe(204)
    await harbour.db.prepare('DELETE FROM auditionTake WHERE file = ?').bind(first.file).run()
    await harbour.stop(game, id)
    runa.told.length = 0

    await begin()

    const ideas = runa.told.map(wordsOf).find((words) => !isQuestions(words)) ?? ''
    expect(ideas).toContain('Write none that is like these')
    expect(ideas).toContain('hits a wet plank, close by.')
  })

  it('goes on when the last of its words are brought, however long that takes', async () => {
    answers = () => null
    const id = await begin()
    const [first, second] = runa.told
    await runa.bring(first!, { answer: writes(wordsOf(first!)) })
    expect(await whole(id)).toMatchObject({ state: 'writing', waits: null })

    await harbour.db
      .prepare('UPDATE wordsTask SET askedAt = askedAt - ?')
      .bind(5 * MINUTE_MS)
      .run()
    await Castings.step(harbour.studio.env, id)
    expect((await whole(id)).waits).toContain('It waits for Claude')

    await runa.bring(second!, { answer: writes(wordsOf(second!)) })
    expect(await whole(id)).toMatchObject({ state: 'making', waits: null })
    expect(runa.told).toHaveLength(2)
    await harbour.stop(game, id)
  })

  it('is asked again for what does not read alone, and an idea it never writes is left out', async () => {
    const id = await begin()
    const hearing = await harbour.toHearing(id)
    runa.told.length = 0
    let refused = ''
    answers = (words) => {
      refused ||= words
      return words === refused ? 'I would rather not.' : writes(words)
    }
    await harbour.doJob(hearing)

    const { passes, state } = await whole(id)
    expect(state).toBe('making')
    expect(passes[1]?.ideas).toHaveLength(3)
    expect(runa.told).toHaveLength(4 + 1 + 1)
    await harbour.stop(game, id)
  })

  it('keeps the questions that read while it asks for the ideas again', async () => {
    let asked = 0
    answers = (words) => {
      if (isQuestions(words)) return writes(words)
      asked += 1
      return asked === 1 ? 'I would rather not.' : writes(words)
    }
    const id = await begin()
    expect((await whole(id)).state).toBe('making')
    expect(runa.told.map(wordsOf).filter(isQuestions)).toHaveLength(1)
    await harbour.stop(game, id)
  })

  it('ends a casting that it answers three times with what does not read', async () => {
    answers = () => 'I would rather not.'
    expect(await whole(await begin())).toMatchObject({
      state: 'failed',
      why: 'The words could not be read three times in a row.',
    })
    expect(runa.told).toHaveLength(2 * 3)
  })

  it('leaves the first shortlist standing when it can write no further', async () => {
    const id = await begin()
    const hearing = await harbour.toHearing(id)
    answers = () => 'I would rather not.'
    runa.told.length = 0
    await harbour.doJob(hearing)

    const { state, shortlist } = await whole(id)
    expect(state).toBe('done')
    expect(shortlist).toHaveLength(10)
    expect(runa.told).toHaveLength(4 * 3)
  })
})
