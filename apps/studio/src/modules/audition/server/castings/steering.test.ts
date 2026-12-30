// Rules: docs/specs/010-audition/castings.md, Steering.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { OpenGame } from '../../../../shared/audition/auditionApi'
import { refusals, type Wish, wish, wishes } from '../../../../shared/casting/steering'
import { castingStudio } from './test/castingStudio'

let harbour: Awaited<ReturnType<typeof castingStudio>>
let game: Awaited<ReturnType<typeof harbour.game>>

const send = (method: string, path: string, body?: unknown) =>
  harbour.audition.call(`/games/${game.id}${path}`, {
    method,
    ...harbour.owner,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const wishFor = async (words: string, moment: string | null = null): Promise<Wish> =>
  wish.parse(await (await send('POST', '/wishes', { words, moment })).json())
const begin = async (body: object = {}) =>
  (await harbour.cast(game.id, { moments: ['boat.docks'], ...body })).begun[0]?.id ?? ''
const whole = (id: string) => harbour.whole(game.id, id)
/** A casting with its first shortlist. */
const heard = async (fit = () => 0.9) => {
  const id = await begin()
  await harbour.doJob(await harbour.toHearing(id), { fit })
  return id
}

beforeAll(async () => {
  harbour = await castingStudio()
})
afterAll(() => harbour.dispose())
beforeEach(async () => {
  await harbour.db.prepare('DELETE FROM graphicsJobs').run()
  await harbour.db
    .prepare('UPDATE auditionCasting SET endedAt = 1, inFlight = 0, wantsRoom = 0')
    .run()
  game = await harbour.game(['boat.docks', 'lamp.lit'])
})

describe('a wish', () => {
  it('stands in the next brief of its moment, after those of the whole game, until it is taken back', async () => {
    await wishFor('softer', 'boat.docks')
    const ofGame = await wishFor('less metal')
    await wishFor('brighter', 'lamp.lit')

    const first = await whole(await begin())
    expect(first.wishes).toEqual(['less metal', 'softer'])
    expect(first.brief.endsWith('- less metal\n- softer')).toBe(true)

    expect((await send('DELETE', `/wishes/${ofGame.id}`)).status).toBe(204)
    expect((await whole(await begin({ anew: true }))).wishes).toEqual(['softer'])
    expect((await whole(first.id)).wishes).toEqual(['less metal', 'softer'])
  })

  it('is listed, and refused where nothing sounds, or when it is gone', async () => {
    const made = await wishFor('drier')

    expect(wishes.parse(await (await send('GET', '/wishes')).json()).items).toEqual([made])
    expect((await send('POST', '/wishes', { words: 'x', moment: null })).status).toBe(400)
    expect((await send('POST', '/wishes', { words: 'drier', moment: 'storm' })).status).toBe(404)
    expect((await send('DELETE', '/wishes/none')).status).toBe(404)
  })

  it("stands ready to press from the judge's own notes, but for one that was asked already", async () => {
    expect((await whole(await heard())).suggests).toEqual(['Make it drier.'])

    await wishFor('Make it drier.')
    const id = await begin({ anew: true })
    await harbour.doJob(await harbour.toHearing(id))

    expect((await whole(id)).suggests).toEqual([])
  })

  it('follows its moment to a new name, and into both halves of a split', async () => {
    await wishFor('softer', 'boat.docks')
    await wishFor('brighter', 'lamp.lit')

    await game.push({
      moments: [
        { ...game.moment('a'), was: ['boat.docks'] },
        { ...game.moment('b'), was: ['boat.docks'] },
        { ...game.moment('c'), was: ['lamp.lit'] },
      ],
    })

    const { items } = wishes.parse(await (await send('GET', '/wishes')).json())
    expect(items.map((one) => `${one.moment}: ${one.words}`).toSorted()).toEqual([
      'a: softer',
      'b: softer',
      'c: brighter',
    ])
  })
})

describe('a refusal', () => {
  it('tells the next brief what he does not like and why, and keeps the sound off the list from then on', async () => {
    const id = await heard()
    const [first] = (await whole(id)).shortlist
    if (first === undefined) throw new Error('no shortlist')

    const refused = await send('PUT', `/refusals/boat.docks/${first.file}`, { why: 'ugly' })
    expect(refused.status).toBe(204)
    await harbour.doJob(await harbour.toHearing(id))

    const { shortlist, takes } = await whole(id)
    expect(shortlist.map((one) => one.file)).not.toContain(first.file)
    expect(takes.find((one) => one.id === first.take)?.left).toBe('it was turned down')
    expect((await whole(await begin({ anew: true }))).brief).toContain(`${first.name} (ugly)`)
  })

  it('may say nothing, says its reason anew, and can be taken back', async () => {
    const file = (await whole(await heard())).shortlist[0]?.file ?? ''
    const path = `/refusals/boat.docks/${file}`
    const listed = async () => refusals.parse(await (await send('GET', '/refusals')).json()).items

    await send('PUT', path, {})
    expect(await listed()).toMatchObject([{ file, why: null }])
    await send('PUT', path, { why: 'alike' })
    expect(await listed()).toMatchObject([{ file, why: 'alike' }])
    await send('DELETE', path)
    expect(await listed()).toEqual([])
    const stranger = `/refusals/boat.docks/${'a'.repeat(64)}.wav`
    expect((await send('PUT', stranger, {})).status).toBe(404)
  })
})

describe('a sound that was left out', () => {
  it('is brought to where it can be chosen', async () => {
    const id = await heard()
    const left = (await whole(id)).takes.find((one) => !one.isListed && one.file !== null)

    const answer = await send('POST', `/castings/${id}/takes/${left?.id}/rescue`)

    expect(await answer.json()).toEqual({ file: left?.file })
    const { takes } = await harbour.answer<OpenGame>(`/games/${game.id}`)
    expect(takes['boat.docks']?.map((one) => one.file)).toContain(left?.file)
    const chosen = await harbour.audition.choose(game.id, harbour.owner, 'boat.docks', {
      files: [left?.file ?? ''],
    })
    expect(chosen.status).toBe(200)
    expect((await send('POST', `/castings/${id}/takes/9z-9/rescue`)).status).toBe(404)
  })
})

describe('the words of a sound', () => {
  const from = { name: 'Knot on wood', prompt: 'A knot hits a plank. TrackType: SFX' }

  it('are changed by a wish, and nothing is made of them', async () => {
    const changed = await send('POST', '/sounds/boat.docks/words', { from, wish: 'drier' })

    expect(await changed.json()).toEqual({
      name: 'Knot on wood',
      prompt: 'A knot hits a plank, drier. TrackType: SFX',
    })
    expect(await harbour.jobs()).toEqual([])
    const nowhere = await send('POST', '/sounds/storm/words', { from, wish: 'drier' })
    expect(nowhere.status).toBe(404)
  })

  it('are what a casting begins at when he takes them', async () => {
    const id = await begin({ from })

    expect((await whole(id)).passes[0]?.ideas[0]?.prompt).toContain('A knot hits a plank')
  })
})
