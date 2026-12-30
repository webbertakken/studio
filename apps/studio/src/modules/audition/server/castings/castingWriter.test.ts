// Rules: castings.md, Going on by itself (the words model has a budget of the day); brainstorming.md, Budget.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CalendarDate } from '../../../../shared/kernel'
import { Castings } from './castings'
import { castingStudio } from './test/castingStudio'

let harbour: Awaited<ReturnType<typeof castingStudio>>
let game: string
let asked: string[]
let answers: (words: string) => string

const eight = (line: (nth: number) => string) =>
  Array.from({ length: 8 }, (_, index) => line(index + 1)).join('\n')

const isAnew = (words: string): boolean => words.includes('Mend the words')

/** A writer that does as it is told. */
const writes = (words: string): string => {
  if (words.includes('Begin each with YES:'))
    return [
      eight((nth) => `YES: Is it dry ${nth}?`),
      'NO: Is there a voice?',
      'NO: Is there music?',
      'SOUND: a dry knock on wood',
    ].join('\n')
  if (isAnew(words)) return '1 | hits a wet plank | hits a dry plank\nNAME: Drier knot'
  return eight((nth) => `${nth} | Knot ${nth} | Knot ${nth} hits a wet plank, close by.`)
}

const step = (id: string) => Castings.step(harbour.studio.env, id)
const whole = (id: string) => harbour.whole(game, id)
const begin = async () => (await harbour.cast(game)).begun[0]?.id ?? ''
/** As if the time it sleeps until had come. */
const wake = () => harbour.db.prepare('UPDATE auditionCasting SET wakeAt = 0').run()

beforeAll(async () => {
  const run = async (_: string, input: { messages: { content: string }[] }) => {
    const words = input.messages.at(-1)?.content ?? ''
    asked.push(words)
    return { response: answers(words) }
  }
  harbour = await castingStudio({ AI: { run } as unknown as Ai })
})
afterAll(() => harbour.dispose())
beforeEach(async () => {
  await harbour.db.prepare('DELETE FROM brainstormWordCalls').run()
  game = (await harbour.game()).id
  asked = []
  answers = writes
})

describe('the writer of a casting', () => {
  it('is asked for questions once, for ideas once, and once for each idea that goes on', async () => {
    const id = await begin()
    await harbour.doJob(await harbour.toHearing(id))

    expect(asked).toHaveLength(6)
    expect(asked.slice(2).every(isAnew)).toBe(true)
    expect(asked[2]).toContain('Make it drier.')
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

  it('leaves out an idea it cannot write anew, and asks no more for it', async () => {
    const id = await begin()
    const hearing = await harbour.toHearing(id)
    asked = []
    let anew = 0
    answers = (words) => {
      if (isAnew(words)) anew += 1
      // Each question is tried three times before it does not read.
      return anew <= 3 ? 'I would rather not.' : writes(words)
    }
    await harbour.doJob(hearing)

    const { passes, state } = await whole(id)
    expect(state).toBe('making')
    expect(passes[1]?.ideas).toHaveLength(3)
    expect(asked).toHaveLength(3 + 3)
    await harbour.stop(game, id)
  })

  it("waits for the next day when today's words are spent, asks nothing until then, and says so", async () => {
    const today = CalendarDate.fromEpochMs(Date.now())
    await harbour.db
      .prepare(
        `INSERT INTO brainstormWordCalls (id, uid, day, call, model, ok, neurons, promptTokens, completionTokens, ms, createdAt)
         VALUES ('spent', 'somebody', ?, 'ideas', 'a-model', 1, 9000, 0, 0, 0, '2026-01-01')`,
      )
      .bind(today)
      .run()
    const id = await begin()
    await step(id)

    expect(asked).toEqual([])
    expect(await whole(id)).toMatchObject({
      state: 'writing',
      waits: "Today's words are spent. It goes on after midnight UTC.",
    })
    const { wakeAt } = (await harbour.db
      .prepare('SELECT wakeAt FROM auditionCasting WHERE id = ?')
      .bind(id)
      .first<{ wakeAt: number }>()) ?? { wakeAt: 0 }
    expect(CalendarDate.fromEpochMs(wakeAt) > today).toBe(true)

    await harbour.db.prepare('DELETE FROM brainstormWordCalls').run()
    await wake()
    await step(id)
    expect(await whole(id)).toMatchObject({ state: 'making', waits: null })
    await harbour.stop(game, id)
  })

  it('ends a casting that it answers three times with what does not read', async () => {
    answers = () => 'I would rather not.'
    const id = await begin()
    for (const state of ['writing', 'writing']) {
      expect(await whole(id)).toMatchObject({ state, waits: 'The writer is asked once more.' })
      await wake()
      await step(id)
    }

    expect((await whole(id)).state).toBe('failed')
  })

  it('leaves the first shortlist standing when it can write no further', async () => {
    const id = await begin()
    const hearing = await harbour.toHearing(id)
    answers = () => 'I would rather not.'
    asked = []
    await harbour.doJob(hearing)

    const { state, shortlist } = await whole(id)
    expect(state).toBe('done')
    expect(shortlist).toHaveLength(10)
    expect(asked).toHaveLength(4 * 3)
  })
})
