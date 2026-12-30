// Rules: docs/specs/010-audition/castings.md, Music.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { OpenGame, Pulled } from '../../../../shared/audition/auditionApi'
import { openGame } from '../../../../shared/audition/auditionApi'
import { type CastingLine, wholeCasting } from '../../../../shared/casting/castingApi'
import type { WorkerMusicTaskPayload } from '../../../../shared/types/music'
import { castingStudio } from './test/castingStudio'

let harbour: Awaited<ReturnType<typeof castingStudio>>
let game: Awaited<ReturnType<typeof harbour.musicGame>>

const begin = async (body: object = {}) => {
  const { begun } = await harbour.cast(game.id, { subject: 'music', moments: ['harbour'], ...body })
  return begun[0]?.id ?? ''
}
const page = () => harbour.answer<OpenGame>(`/games/${game.id}`)
const send = (path: string, method: string, body?: object) =>
  harbour.audition.call(`/games/${game.id}${path}`, {
    method,
    ...harbour.owner,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const choose = (pool: readonly string[], settled = false) =>
  send('/music/harbour', 'PUT', { choice: { pool, settled }, revision: 0 })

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
  await harbour.setJudge(true, 'music')
  game = await harbour.musicGame()
})

describe('a casting of songs', () => {
  it('makes twenty in three passes, hears them whole, and ends with five in front and three behind', async () => {
    const id = await begin()

    const most = await harbour.workOff({ fit: (take) => (take === '3a-1' ? 0.95 : 0.8) })

    const casting = await harbour.whole(game.id, id)
    expect(wholeCasting.parse(casting)).toEqual(casting)
    expect(casting).toMatchObject({
      subject: 'music',
      state: 'done',
      made: 20,
      good: 20,
      inFront: 5,
    })
    expect(casting.passes.map((pass) => [pass.ideas.length, pass.ready])).toEqual([
      [4, 12],
      [2, 4],
      [2, 4],
    ])
    expect(casting.shortlist).toHaveLength(8)
    expect(casting.shortlist[0]).toMatchObject({ take: '3a-1', rank: 1 })
    expect(casting.shortlist[0]?.best).toHaveLength(2)
    expect(casting.shortlist[0]?.worst).not.toBeNull()
    expect(casting.says).toBe('8 songs of 20 that were good enough')
    expect(most).toBe(2)
    expect(
      (await harbour.studio.env.STUDIO_ASSETS.list({ prefix: 'audition/music/' })).objects,
    ).toEqual([])
  })

  it('lies on the page of its game as every song does, in its order, and names who made it', async () => {
    const id = await begin()
    await harbour.workOff()

    const { shortlist } = await harbour.whole(game.id, id)
    const { songs } = openGame.parse(await page())
    const files = shortlist.map((one) => one.file)
    expect(songs.harbour?.map((one) => one.file)).toEqual(files)
    expect(songs.harbour?.[0]).toMatchObject({
      model: 'ace-music-v1-flash',
      about: '84 beats a minute · E minor',
      seconds: 180,
      level: -16,
    })
    expect(songs.harbour?.[0]?.shape).toHaveLength(200)

    await choose(files.slice(0, 1), true)
    const pulled = await (await harbour.audition.byKey(game.key, 'GET', '/pull')).json<Pulled>()
    expect(pulled.music[0]?.songs[0]?.licence).toContain('ACE Music')
  })

  it('asks for an atmosphere, as an MP3 as long as the place needs, whatever the sheet says', async () => {
    await begin()

    const [first] = await harbour.jobs()
    const task = JSON.parse(first?.task ?? '{}') as WorkerMusicTaskPayload

    expect(task).toMatchObject({ kind: 'music', ext: 'mp3', duration: 180 })
    expect(task.caption).toContain('stays in the background, without a lead melody')
    expect(task).not.toHaveProperty('loop')
  })
})

describe('the gate of songs', () => {
  it.each([
    ['silent', { loudness: -70 }],
    ['clipped', { clipped: 0.02 }],
    ['too short', { seconds: 60 }],
    ['too long', { seconds: 260 }],
  ])('stands behind the hearing, and turns away what is %s', async (why, change) => {
    const id = await begin()
    const hearing = await harbour.toHearing(id)
    await harbour.doJob(hearing, { measured: (take) => (take === '1a-1' ? change : {}) })

    const { takes, passes, shortlist } = await harbour.whole(game.id, id)

    expect(takes.find((one) => one.id === '1a-1')?.left).toBe(why)
    expect(passes[0]).toMatchObject({ ready: 11, gated: 1 })
    expect(shortlist.map((one) => one.take)).not.toContain('1a-1')
  })

  it('ends a casting none of whose songs can be used, and says what was wrong', async () => {
    const id = await begin()
    await harbour.doJob(await harbour.toHearing(id), { measured: () => ({ loudness: -80 }) })

    expect(await harbour.whole(game.id, id)).toMatchObject({
      state: 'failed',
      why: 'None of 12 songs could be used: silent.',
      shortlist: [],
    })
    expect((await page()).songs).toEqual({})
  })

  it('lets through what a machine did not measure, drawn flat at the level the model gives', async () => {
    const id = await begin()
    await harbour.finish(id, { measured: () => null })

    const { songs } = openGame.parse(await page())
    expect(songs.harbour).toHaveLength(8)
    expect(songs.harbour?.[0]).toMatchObject({ about: null, level: -16, seconds: 180 })
  })
})

describe('when nobody can judge songs', () => {
  it('shows the first eight as they were made, judged by nobody', async () => {
    await harbour.setJudge(false)
    const id = await begin()
    await harbour.workOff()

    expect(await harbour.whole(game.id, id)).toMatchObject({
      state: 'done',
      good: null,
      why: 'The studio has no judge for songs yet.',
      says: '8 songs, judged by nobody',
    })
    expect((await page()).songs.harbour).toHaveLength(8)
  })
})

describe('a place that wants more songs', () => {
  it('is cast again: what is in is named, and stays whatever leaves the shortlist', async () => {
    const id = await begin()
    await harbour.workOff()
    const { shortlist } = await harbour.whole(game.id, id)
    const [kept, refused] = shortlist
    await choose([kept?.file ?? ''])
    await send(`/refusals/harbour/${refused?.file}`, 'PUT', { why: 'tiring' })

    const again = await begin()

    const { brief } = await harbour.whole(game.id, again)
    expect(brief).toContain(
      `These songs play there already; what comes belongs with them and repeats none of them: ${kept?.name} (84 beats a minute · E minor).`,
    )
    expect(brief).toContain(`${refused?.name} (tiring)`)
  })

  it('has a song in the pool stand in the shortlist to the end, and takes the others off the page', async () => {
    const id = await begin()
    const fit = (take: string) => (take === '1d-3' ? 0.61 : take.startsWith('1') ? 0.7 : 0.95)
    await harbour.doJob(await harbour.toHearing(id), { fit })
    const kept = (await harbour.whole(game.id, id)).shortlist.at(-1)?.file ?? ''
    await choose([kept])

    await harbour.finish(id, { fit })

    const { shortlist } = await harbour.whole(game.id, id)
    expect(shortlist.map((one) => one.file)).toContain(kept)
    expect((await page()).songs.harbour).toHaveLength(8)
  })
})

describe('songs beside sounds', () => {
  it('have places in the queue of their own: two of a casting, four of all', async () => {
    game = await harbour.musicGame(['a', 'b', 'c'])
    const { id: sounds } = await harbour.game()
    await harbour.cast(sounds)

    await begin({ moments: ['a', 'b', 'c'] })

    const kinds = (await harbour.jobs()).map((one) => one.kind)
    expect(kinds.filter((one) => one === 'music')).toHaveLength(4)
    expect(kinds.filter((one) => one === 'sound')).toHaveLength(6)
  })

  it('are listed by themselves, and follow or leave with their place', async () => {
    const id = await begin()
    const list = (query: string) =>
      harbour.answer<{ items: CastingLine[] }>(`/games/${game.id}/castings${query}`)

    expect((await list('')).items).toEqual([])
    expect((await list('?subject=music')).items.map((one) => one.id)).toEqual([id])
    expect((await send('/castings?subject=noise', 'GET')).status).toBe(400)

    await game.push(['harbour', 'storm'])
    expect((await harbour.whole(game.id, id)).state).toBe('making')
    await game.push(['storm'])
    expect((await harbour.whole(game.id, id)).state).toBe('stopped')
  })

  it('take their own wishes alone', async () => {
    await send('/wishes', 'POST', { words: 'less metal' })
    await send('/wishes', 'POST', { words: 'slower, more room', subject: 'music' })
    await send('/wishes', 'POST', { words: 'no drums', subject: 'music', moment: 'harbour' })

    const id = await begin()

    expect((await harbour.whole(game.id, id)).wishes).toEqual(['slower, more room', 'no drums'])
    const refused = await send('/wishes', 'POST', { words: 'softer', moment: 'harbour' })
    expect(refused.status).toBe(404)
  })
})

describe('the song in hand', () => {
  it('has its words changed by a wish, and still is asked for as an atmosphere', async () => {
    const from = { name: 'Rope and tide', prompt: 'A slow accordion by the water, far back.' }

    const words = await harbour.answer<{ prompt: string }>(
      `/games/${game.id}/songs/harbour/words`,
      {
        method: 'POST',
        body: JSON.stringify({ from, wish: 'with rain' }),
      },
    )

    expect(words.prompt).toContain('with rain')
    expect(words.prompt).toContain('stays in the background')
  })

  it('comes back when a casting left it out', async () => {
    const id = await begin()
    await harbour.workOff()
    const { takes } = await harbour.whole(game.id, id)
    const out = takes.find((one) => !one.isListed)

    const response = await send(`/castings/${id}/takes/${out?.id}/rescue`, 'POST')

    expect(response.status).toBe(200)
    expect((await page()).songs.harbour?.map((one) => one.file)).toContain(out?.file)
  })
})

describe('a casting that begins with the songs that lie there', () => {
  let last = 0
  const file = async (title: string) => {
    last += 1
    const answer = await harbour.audition.compose(game.id, harbour.owner, { title, last })
    return (await answer.json<{ file: string }>()).file
  }
  /** Nothing is made before it, so it is the only job there is. */
  const firstHearing = async () => {
    const [hearing] = await harbour.jobs()
    if (hearing?.kind !== 'audio_judge') throw new Error('nobody is to hear it')
    return hearing
  }
  const titles = async () => (await page()).songs['harbour']?.map((one) => one.title) ?? []

  it('hears them before any is made, puts them all in order, and then makes what may be better', async () => {
    const filed = [await file('Kettle On'), await file('Slack Tide'), await file('Low Lamp')]

    const id = await begin({ filed: true })
    const hearing = await firstHearing()
    expect((JSON.parse(hearing.task) as { takes: object[] }).takes).toHaveLength(3)
    expect((await harbour.progress(game.id, id)).says).toBe('First pass: listening to 3')
    const fit = (take: string) => ({ '1a-1': 0.7, '1b-1': 0.9 })[take] ?? 0.8
    await harbour.doJob(hearing, { fit })
    const first = await harbour.progress(game.id, id)
    expect(first.shortlist.map((one) => one.name)).toEqual(['Slack Tide', 'Low Lamp', 'Kettle On'])
    expect(first.shortlist.map((one) => one.file)).toEqual([filed[1], filed[2], filed[0]])

    await harbour.finish(id, { fit })

    const casting = await harbour.whole(game.id, id)
    expect(wholeCasting.parse(casting)).toEqual(casting)
    expect(casting.passes.map((pass) => pass.ready)).toEqual([3, 4, 4])
    expect(casting).toMatchObject({ state: 'done', made: 11 })
    expect(casting.shortlist.length).toBeGreaterThan(8)
  })

  it('takes none of them away, whatever is heard, and leaves its words as they were', async () => {
    await file('Kettle On')
    await file('Slack Tide')
    const before = (await page()).songs['harbour']

    const id = await begin({ filed: true })
    await harbour.doJob(await firstHearing(), { fit: () => 0.9 })
    await harbour.finish(id, { fit: (take) => (take.startsWith('1a') ? 0.1 : 0.9) })

    const after = (await page()).songs['harbour'] ?? []
    expect(after.filter((one) => before?.some((old) => old.file === one.file))).toEqual(before)
  })

  it('hears a song that is shorter than the place would ask, or whose loop jumps', async () => {
    await file('Kettle On')
    const id = await begin({ filed: true })

    await harbour.doJob(await firstHearing(), { measured: () => ({ seconds: 20 }) })

    expect((await harbour.progress(game.id, id)).shortlist.map((one) => one.name)).toEqual([
      'Kettle On',
    ])
  })

  it('leaves out what a person turned down there', async () => {
    await file('Kettle On')
    const refused = await file('Slack Tide')
    await send(`/refusals/harbour/${refused}`, 'PUT', { why: 'tiring' })

    await begin({ filed: true })
    const hearing = await firstHearing()

    expect((JSON.parse(hearing.task) as { takes: object[] }).takes).toHaveLength(1)
    expect(await titles()).toContain('Slack Tide')
  })

  it('is refused where no song lies, where too many do, and for sounds', async () => {
    const ask = async (body: object) => {
      const asked = { subject: 'music', moments: ['harbour'], filed: true, ...body }
      const answer = await send('/castings', 'POST', asked)
      return [answer.status, (await answer.json<{ error?: string }>()).error]
    }
    expect(await ask({})).toEqual([400, 'No song lies at harbour yet'])
    expect(await ask({ subject: 'sound' })).toEqual([
      400,
      'Only a casting of songs begins with those that lie there',
    ])
    for (let nth = 1; nth <= 25; nth += 1) await file(`Song ${nth}`)
    expect(await ask({})).toEqual([
      400,
      '25 songs lie at harbour, and one hearing holds 24: turn some down first',
    ])
  })
})
