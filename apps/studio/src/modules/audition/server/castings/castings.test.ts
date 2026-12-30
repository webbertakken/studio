// Rules: docs/specs/010-audition/castings.md, Sounds; Going on by itself.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { OpenGame } from '../../../../shared/audition/auditionApi'
import { castingLine, castingLines, wholeCasting } from '../../../../shared/casting/castingApi'
import { Castings } from './castings'
import { castingStudio, silence } from './test/castingStudio'

let harbour: Awaited<ReturnType<typeof castingStudio>>
let game: Awaited<ReturnType<typeof harbour.game>>

const begin = async (moment = 'boat.docks') => {
  const { begun } = await harbour.cast(game.id, { moments: [moment] })
  return begun[0]?.id ?? ''
}
const firstJob = async () => {
  const [first] = await harbour.jobs()
  if (first === undefined) throw new Error('nothing is queued')
  return first
}
const ids = async (status?: string) => (await harbour.jobs(status)).map((one) => one.id)

beforeAll(async () => {
  harbour = await castingStudio()
})
afterAll(() => harbour.dispose())
beforeEach(async () => {
  await harbour.db.prepare('DELETE FROM graphicsJobs').run()
  await harbour.db
    .prepare(
      `UPDATE auditionCasting SET endedAt = 1, state = 'stopped', inFlight = 0, wantsRoom = 0`,
    )
    .run()
  await harbour.setJudge(true)
  game = await harbour.game()
})

describe('the castings of a game', () => {
  it('say whether a judge stands, so that a page says it before a press', async () => {
    const read = async () => castingLines.parse(await harbour.lines(game.id)).judges
    expect((await read()).sound).toBe(true)
    await harbour.setJudge(false)
    expect((await read()).sound).toBe(false)
  })
})

describe('a casting from the first question to the ten', () => {
  it('needs no page: it asks, makes, hears, writes anew, ends with ten and clears its jobs', async () => {
    const id = await begin()
    const most = await harbour.workOff()

    const casting = await harbour.whole(game.id, id)

    expect(wholeCasting.parse(casting)).toEqual(casting)
    expect(casting).toMatchObject({
      state: 'done',
      waits: null,
      secondsLeft: null,
      made: 72,
      good: 72,
    })
    expect(casting.questions).toHaveLength(10)
    expect(casting.passes.map((pass) => [pass.ideas.length, pass.ready])).toEqual([
      [8, 48],
      [4, 24],
    ])
    expect(casting.shortlist).toHaveLength(10)
    expect(casting.takes.filter((one) => one.isListed)).toHaveLength(10)
    expect(casting.takes.filter((one) => !one.isListed).every((one) => one.left !== null)).toBe(
      true,
    )
    expect(most).toBe(6)
    expect(await ids('done')).toEqual([])
    const raw = await harbour.studio.env.STUDIO_ASSETS.list({ prefix: 'audition/sound/' })
    expect(raw.objects).toEqual([])

    const { takes } = await harbour.answer<OpenGame>(`/games/${game.id}`)
    const files = casting.shortlist.map((one) => one.file)
    expect(takes['boat.docks']?.map((one) => one.file).toSorted()).toEqual(files.toSorted())
    const first = await harbour.audition.call(`/games/${game.id}/files/${files[0]}`, harbour.owner)
    expect(first.status).toBe(200)
  })

  it('shows its first ten after the first hearing, and a sound in the pool stays whatever comes', async () => {
    const id = await begin()
    const worst = '1h-6'
    const fit = (take: string) => (take === worst ? 0.61 : take.startsWith('1') ? 0.7 : 0.95)
    await harbour.doJob(await harbour.toHearing(id), { fit })
    const first = await harbour.progress(game.id, id)
    expect(castingLine.parse(first)).toEqual(first)
    expect(first).toMatchObject({ state: 'making', says: 'Second pass: 0 of 24 made' })
    expect(first.shortlist).toHaveLength(10)
    const kept = first.shortlist.at(-1)?.file ?? ''
    await harbour.audition.choose(game.id, harbour.owner, 'boat.docks', {
      files: [kept],
      settled: false,
    })

    await harbour.finish(id, { fit })

    const { shortlist, state } = await harbour.whole(game.id, id)
    expect(state).toBe('done')
    expect(shortlist.map((one) => one.file)).toContain(kept)
    expect(shortlist.filter((one) => one.take.startsWith('2')).length).toBeGreaterThan(4)
  })

  it('makes a third pass while fewer than ten are good enough', async () => {
    const id = await begin()
    await harbour.finish(id, {
      fit: (take) => (take.startsWith('1') ? 0.3 : take.startsWith('2a') ? 0.8 : 0.35),
    })

    const { passes, shortlist, says, state } = await harbour.whole(game.id, id)

    expect(state).toBe('done')
    expect(passes.map((pass) => pass.ready)).toEqual([48, 24, 16])
    expect(shortlist).toHaveLength(2)
    expect(says).toMatch(/^2 sounds of \d+ that were good enough$/)
  })

  it('keeps out what the gate turns away, with what was wrong', async () => {
    const id = await begin()
    await harbour.doJob(await firstJob(), { sound: () => silence() })

    const { takes } = await harbour.whole(game.id, id)

    expect(takes.find((one) => one.id === '1a-1')).toMatchObject({ file: null, left: 'silent' })
  })
})

describe('when something goes wrong', () => {
  it('orders everything once, however many step it at once', async () => {
    const id = await begin()
    await harbour.letGo()

    await Promise.all(Array.from({ length: 6 }, () => Castings.step(harbour.studio.env, id)))

    expect(await ids()).toHaveLength(6)
    const first = await firstJob()
    await harbour.setJob(first.id, { status: 'queued' })
    await harbour.doJob(first)
    expect(await ids()).toHaveLength(6)
    expect((await harbour.whole(game.id, id)).takes).toHaveLength(1)
  })

  it('queues again what a step wrote down and never brought to the queue', async () => {
    await begin()
    const before = await ids()
    await harbour.db.prepare('DELETE FROM graphicsJobs').run()
    await harbour.letGo()

    await Castings.onTheClock(harbour.studio.env, new Date())

    expect(await ids()).toEqual(before)
  })

  it('goes on after a step that died: it lets go by itself, and ten in a row end it', async () => {
    const id = await begin()
    const set = (stumbles: number) =>
      harbour.db
        .prepare('UPDATE auditionCasting SET stumbles = ?, busyUntil = 0 WHERE id = ?')
        .bind(stumbles, id)
        .run()

    await set(9)
    await Castings.step(harbour.studio.env, id)
    expect((await harbour.whole(game.id, id)).state).toBe('making')
    await set(10)
    await Castings.step(harbour.studio.env, id)

    expect(await harbour.whole(game.id, id)).toMatchObject({
      state: 'failed',
      why: 'The studio stumbled over it too often.',
    })
    expect(await ids()).toEqual([])
  })

  it('waits while a machine that went away gives its job back', async () => {
    const id = await begin()
    const first = await firstJob()
    await harbour.setJob(first.id, { status: 'claimed', attempts: 1 })
    await Castings.step(harbour.studio.env, id)
    expect(await ids()).toHaveLength(5)

    await harbour.setJob(first.id, { status: 'queued', attempts: 1 })
    await harbour.doJob(first)

    expect((await harbour.whole(game.id, id)).passes[0]).toMatchObject({ ready: 1, lost: 0 })
  })

  it('loses a sound that failed for good, with its reason, and orders the next', async () => {
    const id = await begin()

    await harbour.doJob(await firstJob(), { sound: () => null })

    const { takes, passes, state } = await harbour.whole(game.id, id)
    expect(state).toBe('making')
    expect(passes[0]).toMatchObject({ ready: 0, lost: 1 })
    expect(takes).toMatchObject([{ id: '1a-1', file: null, left: 'the model fell over' }])
    expect(await ids()).toHaveLength(6)
  })

  it('gives up a sound that failed three times, whatever the queue still means to try', async () => {
    const id = await begin()
    const first = await firstJob()
    await harbour.setJob(first.id, { status: 'queued', attempts: 3, error: 'out of memory' })

    await Castings.jobEnded(harbour.studio.env, first.id)

    expect(await ids('failed')).toEqual([first.id])
    expect((await harbour.whole(game.id, id)).passes[0]).toMatchObject({ lost: 1 })
  })

  it('has failed when not one sound could be used, and says what was wrong', async () => {
    const id = await begin()
    await harbour.hurry(id, { isSilent: true })
    await harbour.workOff({ sound: () => silence() })

    expect(await harbour.whole(game.id, id)).toMatchObject({
      state: 'failed',
      why: 'None of 48 sounds could be used: silent.',
      shortlist: [],
    })
  })

  it('goes on unjudged after a hearing that failed three times in the queue, and cancels it', async () => {
    const id = await begin()
    const hearing = await harbour.toHearing(id)
    await harbour.setJob(hearing.id, { status: 'queued', attempts: 2, error: 'out of memory' })
    await Castings.jobEnded(harbour.studio.env, hearing.id)
    expect((await harbour.whole(game.id, id)).state).toBe('hearing')

    await harbour.setJob(hearing.id, { status: 'queued', attempts: 3, error: 'out of memory' })
    await Castings.jobEnded(harbour.studio.env, hearing.id)

    const casting = await harbour.whole(game.id, id)
    expect(casting).toMatchObject({
      state: 'done',
      good: null,
      says: '10 sounds, judged by nobody',
      why: 'The hearing failed 3 times: out of memory',
    })
    expect(casting.shortlist.slice(0, 3).map((one) => one.take)).toEqual(['1a-1', '1b-1', '1c-1'])
    expect(await ids('failed')).toEqual([hearing.id])
  })

  it('asks anew after an answer that does not read, and keeps its place in the queue', async () => {
    const id = await begin()
    const hearing = await harbour.toHearing(id)
    await harbour.setJob(hearing.id, { status: 'done', result: { judge: 'harbour_judge' } })
    await Castings.jobEnded(harbour.studio.env, hearing.id)

    const again = await firstJob()
    expect(again).toMatchObject({ kind: 'audio_judge' })
    expect(again.id).not.toBe(hearing.id)
    await harbour.doJob(again)

    expect(await harbour.whole(game.id, id)).toMatchObject({ state: 'making', good: 48 })
  })

  it('shows what it made when the studio has no judge, and says so', async () => {
    await harbour.setJudge(false)
    const id = await begin()
    await harbour.hurry(id)
    await harbour.workOff()

    expect(await harbour.whole(game.id, id)).toMatchObject({
      state: 'done',
      good: null,
      why: 'The studio has no judge for sounds yet.',
    })
  })

  it('says that it waits for a machine that can judge, and goes on once one can', async () => {
    const id = await begin()
    const hearing = await harbour.toHearing(id)
    await harbour.db
      .prepare(`UPDATE graphicsJobs SET queuedAt = '2026-01-01T00:00:00.000Z' WHERE id = ?`)
      .bind(hearing.id)
      .run()
    await harbour.letGo()

    await harbour.progress(game.id, id)

    expect(await harbour.progress(game.id, id)).toMatchObject({
      state: 'hearing',
      says: 'First pass: listening to 48',
      waits: 'It waits for a machine that can judge.',
      secondsLeft: null,
    })
    await harbour.doJob(hearing)
    expect(await harbour.progress(game.id, id)).toMatchObject({ state: 'making', waits: null })
  })

  it('ends when a person stops it: what is queued leaves the queue, what runs is not listened to', async () => {
    const id = await begin()
    const first = await firstJob()
    await harbour.setJob(first.id, { status: 'claimed' })

    expect(await harbour.stop(game.id, id)).toMatchObject({
      state: 'stopped',
      why: 'It was stopped.',
    })

    expect(await ids()).toEqual([])
    expect(await ids('claimed')).toEqual([first.id])
    await harbour.doJob(first)
    expect((await harbour.whole(game.id, id)).takes).toEqual([])
    expect(await ids()).toEqual([])
  })
})

describe('the queue', () => {
  it('holds twelve jobs of all castings at most, and the oldest goes first', async () => {
    game = await harbour.game(['a', 'b', 'c'])
    const { begun } = await harbour.cast(game.id, { moments: ['a', 'b', 'c'] })
    const [a, b, c] = begun.map((one) => one.id)
    const states = async () => {
      const looked = [a, b, c].map((id) => harbour.progress(game.id, id ?? ''))
      return (await Promise.all(looked)).map((one) => one.state)
    }
    expect(await ids()).toHaveLength(12)
    expect(await states()).toEqual(['making', 'making', 'writing'])

    await harbour.finish(a ?? '')

    expect(await states()).toEqual(['done', 'making', 'making'])
    expect(await ids()).toHaveLength(12)
  })
})

describe('what a person asks', () => {
  it('leaves a casting that runs alone, unless he wants it anew', async () => {
    const first = await begin()

    expect(await harbour.cast(game.id)).toEqual({ begun: [], running: ['boat.docks'] })
    const { begun } = await harbour.cast(game.id, { moments: ['boat.docks'], anew: true })

    expect(begun).toHaveLength(1)
    expect(await harbour.whole(game.id, first)).toMatchObject({
      state: 'stopped',
      why: 'It was cast anew.',
    })
    expect(await ids()).toHaveLength(6)
  })

  it('is refused for a moment without a sound, and for who may not choose', async () => {
    const asked = (who: object, moments: string[]) =>
      harbour.audition.call(`/games/${game.id}/castings`, {
        method: 'POST',
        body: JSON.stringify({ moments }),
        ...who,
      })

    expect((await asked(harbour.owner, ['harbour'])).status).toBe(404)
    expect((await asked({}, ['boat.docks'])).status).toBe(401)
  })

  it('lists the newest of every moment, and all of one', async () => {
    const first = await begin()
    await harbour.stop(game.id, first)
    await harbour.db
      .prepare('UPDATE auditionCasting SET startedAt = startedAt - 1000 WHERE id = ?')
      .bind(first)
      .run()
    const second = await begin()
    const listed = async (query = '') =>
      (
        await harbour.answer<{ items: { id: string }[] }>(`/games/${game.id}/castings${query}`)
      ).items.map((one) => one.id)

    expect(await listed()).toEqual([second])
    expect(await listed('?moment=boat.docks')).toEqual([second, first])
  })
})

describe('a sheet that is pushed meanwhile', () => {
  it('takes a casting along to the new name of its moment, which ends as it began', async () => {
    const id = await begin()
    const { brief } = await harbour.whole(game.id, id)

    await game.push({
      moments: [{ ...game.moment('boat.lands'), was: ['boat.docks'], when: 'Something else' }],
    })
    await harbour.finish(id)

    const casting = await harbour.whole(game.id, id)
    expect(casting).toMatchObject({ state: 'done', moment: 'boat.lands', brief })
    const { takes } = await harbour.answer<OpenGame>(`/games/${game.id}`)
    expect(takes['boat.lands']).toHaveLength(10)
  })

  it('stops a casting whose moment left the game', async () => {
    const id = await begin()

    await game.push({ moments: [game.moment('lamp.lit')] })

    expect(await harbour.whole(game.id, id)).toMatchObject({
      state: 'stopped',
      why: 'Its moment left the game.',
    })
    expect(await ids()).toEqual([])
  })

  it('goes on with one casting where two moments became one', async () => {
    game = await harbour.game(['a', 'b'])
    await harbour.cast(game.id, { moments: ['a', 'b'] })

    await game.push({ moments: [{ ...game.moment('c'), was: ['a', 'b'] }] })

    const { items } = await harbour.answer<{ items: { state: string }[] }>(
      `/games/${game.id}/castings?moment=c`,
    )
    expect(items.map((one) => one.state).toSorted()).toEqual(['making', 'stopped'])
  })
})
