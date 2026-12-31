// Rules: docs/specs/012-reports/reports.md.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MINUTE_MS } from '../../../shared/kernel'
import type { ReportSent, SeenReports } from '../../../shared/reports/reportsApi'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import { createFakeReflex, type FakeReflex } from '../../../test/worker/fakeReflex'
import {
  OWNER_EMAIL,
  startMemoryStudio,
  type StudioWorker,
} from '../../../test/worker/studioWorker'
import { Handover } from './handover'
import { Releases } from './releases'

const PROJECT = 'https://reflex.test/takken/studio'
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

let studio: StudioWorker
let telemetry: TelemetrySinkHandle
let reflex: FakeReflex
let owner: string
let ada: string
let made = 0

/** A report as a page sends it, of an id of its own. */
const report = (more: Partial<ReportSent> = {}): ReportSent => {
  made += 1
  return {
    id: `report-${made}`,
    kind: 'bug',
    title: 'The song starts over',
    details: 'I chose a sound, and the song began again.',
    version: '596d974',
    page: '/audition/g1?tab=sounds&moment=bell',
    context: [['Browser', 'Chrome 153 on Android']],
    errors: [{ at: '2030-01-02T10:00:00.000Z', said: 'GET /audition answered 503' }],
    picture: { data: PNG, source: 'captured' },
    ...more,
  }
}

const post = (path: string, cookie: string | undefined, body: unknown) =>
  studio.request(`/api/v1/reports${path}`, {
    method: 'POST',
    ...(cookie !== undefined && { cookie }),
    body: JSON.stringify(body),
  })
const get = (path: string, cookie: string) => studio.request(`/api/v1/reports${path}`, { cookie })
const seen = async (cookie: string) => (await get('', cookie)).json<SeenReports>()
const news = async (cookie: string) =>
  (await (await get('/news', cookie)).json<{ news: number }>()).news

beforeAll(async () => {
  studio = await startMemoryStudio({ REFLEX_PROJECT: PROJECT, REFLEX_SITE_KEY: 'sites' })
  owner = await studio.signIn(OWNER_EMAIL)
  await studio.request('/api/v1/invites', {
    method: 'POST',
    cookie: owner,
    body: JSON.stringify({ email: 'ada@studio.test', role: 'member' }),
  })
  ada = await studio.signIn('ada@studio.test')
})
afterAll(() => studio.dispose())

beforeEach(() => {
  telemetry = installTelemetrySink()
  reflex = createFakeReflex({ project: PROJECT, key: 'sites' })
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
    reflex.fetch(new Request(input, init)),
  )
})
afterEach(async () => {
  telemetry.uninstall()
  vi.unstubAllGlobals()
  await studio.env.STUDIO_DB.exec('DELETE FROM sentReport')
  await studio.env.STUDIO_DB.exec('DELETE FROM reportReader')
  await studio.env.STUDIO_DB.exec('DELETE FROM toldRelease')
})

describe('sending a report', () => {
  it('hands all of it to Reflex, by the member who is signed in', async () => {
    const sent = report()
    expect((await post('', ada, sent)).status).toBe(201)

    const [came] = reflex.reports()
    expect(came).toMatchObject({
      id: sent.id,
      title: sent.title,
      details: sent.details,
      version: '596d974',
      page: sent.page,
      errors: sent.errors,
      picture: sent.picture,
      reporter: { name: 'ada', kind: 'account' },
    })
    expect(came?.context).toEqual([
      ['Browser', 'Chrome 153 on Android'],
      ['Role', 'member'],
    ])
  })

  it('is there once when it is sent twice', async () => {
    const sent = report()
    await post('', ada, sent)
    expect((await post('', ada, sent)).status).toBe(201)
    expect(reflex.reports()).toHaveLength(1)
  })

  it('names the release of the studio when the sender names none', async () => {
    await post('', ada, { id: 'by-command', kind: 'idea', title: 'Sort by date' })
    expect(reflex.reports()[0]).toMatchObject({ version: '0123abc', kind: 'idea', picture: null })
  })

  it.each([
    ['no title', { title: '  ' }],
    ['a kind that is none', { kind: 'praise' as 'bug' }],
    ['a version with a sentence in it', { version: 'the one of today' }],
    ['a picture that is none', { picture: { data: 'data:image/png;base64,aGVsbG8=' } }],
    ['a drawing', { picture: { data: 'data:image/svg+xml;base64,aGVsbG8=', source: 'uploaded' } }],
  ])('is refused with %s, and nothing is kept', async (_, wrong) => {
    const answer = await post('', ada, { ...report(), ...wrong })
    expect(answer.status).toBe(400)
    expect((await seen(ada)).reports).toEqual([])
  })

  it('needs somebody who is signed in', async () => {
    expect((await post('', undefined, report())).status).toBe(401)
  })

  it('is refused past what a report may hold', async () => {
    const answer = await post('', ada, { ...report(), details: 'x'.repeat(2_000_000) })
    expect(answer.status).toBe(413)
  })
})

describe('a report that Reflex does not take', () => {
  const later = (minutes: number) => new Date(Date.now() + minutes * MINUTE_MS)

  it('waits in the studio, says saved, and goes out by the clock', async () => {
    reflex.refuseWith(() => Promise.reject(new TypeError('fetch failed')))
    await post('', ada, report())
    expect(await seen(ada)).toMatchObject({
      isWhole: false,
      reports: [{ stands: 'saved', number: null, title: 'The song starts over' }],
    })

    reflex.refuseWith(null)
    await Handover.onTheClock(studio.env, later(2))
    expect(reflex.reports()[0]?.picture?.data).toBe(PNG)
    expect(await seen(ada)).toMatchObject({
      isWhole: true,
      reports: [{ stands: 'received', number: 1 }],
    })
  })

  it('waits longer after each try', async () => {
    reflex.refuseWith(() => new Response('away', { status: 503 }))
    await post('', ada, report())
    await Handover.onTheClock(studio.env, later(2))
    reflex.refuseWith(null)
    await Handover.onTheClock(studio.env, later(5))
    expect(reflex.reports()).toHaveLength(0)
    await Handover.onTheClock(studio.env, later(8))
    expect(reflex.reports()).toHaveLength(1)
  })

  it('waits as long as Reflex asks when the day is full', async () => {
    const full = { status: 429, headers: { 'retry-after': '7200' } }
    reflex.refuseWith(() => new Response('enough for today', full))
    await post('', ada, report())
    reflex.refuseWith(null)
    await Handover.onTheClock(studio.env, later(60))
    expect(reflex.reports()).toHaveLength(0)
    await Handover.onTheClock(studio.env, later(121))
    expect(reflex.reports()).toHaveLength(1)
  })

  it('is kept and told as an incident when Reflex refuses it for what it is', async () => {
    reflex.refuseWith(() => new Response('title has to be shorter', { status: 400 }))
    await post('', ada, report())
    expect(telemetry.entries.filter(({ channel }) => channel === 'incident')).toMatchObject([
      { scope: 'reports', fields: { status: 400, why: 'title has to be shorter' } },
    ])
    expect((await seen(ada)).reports).toHaveLength(1)
  })
})

describe('what came of it', () => {
  it('is news until it was read', async () => {
    await post('', ada, report())
    expect(await news(ada)).toBe(0)
    reflex.answer(1, { words: 'It plays on now.', version: '596d974', points: 2 })
    expect(await news(ada)).toBe(1)

    const { reports, points, asOf } = await seen(ada)
    expect(points).toEqual({ all: 2, bug: 2, idea: 0 })
    expect(reports).toMatchObject([
      { stands: 'done', isNew: true, answers: [{ by: 'Studio', words: 'It plays on now.' }] },
    ])
    expect((await post('/read', ada, { asOf })).status).toBe(204)
    expect(await news(ada)).toBe(0)
    expect((await seen(ada)).reports[0]?.isNew).toBe(false)
  })

  it('is the business of its reporter alone', async () => {
    await post('', ada, report())
    reflex.answer(1, { words: 'It plays on now.', version: '596d974' })
    expect((await seen(owner)).reports).toEqual([])
    expect((await get('/1/picture', owner)).status).toBe(404)
    expect((await post('/1/stars', owner, { given: 1 })).status).toBe(404)
  })

  it('has the picture that was sent and the one of the answer', async () => {
    await post('', ada, report())
    reflex.answer(1, { words: 'Look.', version: '596d974', picture: PNG })
    for (const path of ['/1/picture', '/1/answers/1/picture']) {
      const answer = await get(path, ada)
      expect(answer.headers.get('content-type')).toBe('image/png')
      expect(answer.headers.get('content-security-policy')).toContain('sandbox')
      expect(answer.headers.get('cache-control')).toContain('private')
      expect((await answer.arrayBuffer()).byteLength).toBeGreaterThan(50)
    }
    expect((await get('/1/answers/2/picture', ada)).status).toBe(404)
    expect((await get('/x/picture', ada)).status).toBe(404)
  })

  it('takes stars once there is an answer, and comes back with few of them and words', async () => {
    await post('', ada, report())
    expect((await post('/1/stars', ada, { given: 5 })).status).toBe(409)
    reflex.answer(1, { words: 'It plays on now.', version: '596d974' })
    expect((await post('/1/stars', ada, { given: 2, words: 'Still.' })).status).toBe(204)
    expect((await seen(ada)).reports[0]).toMatchObject({
      stands: 'back',
      points: 0,
      stars: { given: 2, words: 'Still.' },
    })
    expect((await post('/1/stars', ada, { given: 6 })).status).toBe(400)
  })

  it('asks Reflex nothing about somebody who never reported', async () => {
    reflex.refuseWith(() => {
      throw new Error('asked')
    })
    expect(await seen(owner)).toMatchObject({ isWhole: true, reports: [] })
    expect(await news(owner)).toBe(0)
  })

  it('says so when it could not be read, and shows what waits', async () => {
    await post('', ada, report())
    reflex.refuseWith(() => new Response('away', { status: 503 }))
    expect(await seen(ada)).toMatchObject({ isWhole: false, reports: [] })
    expect((await post('/1/stars', ada, { given: 5 })).status).toBe(503)
  })
})

describe('the release that runs', () => {
  it('is told once, and lets the answer out that waits for it', async () => {
    await post('', ada, report())
    reflex.answer(1, { words: 'It plays on now.', version: 'abcdef1' })
    expect((await seen(ada)).reports[0]).toMatchObject({ stands: 'looking', answers: [] })

    const told = vi.spyOn(reflex, 'fetch')
    await Releases.onTheClock(studio.env, new Date(), 'abcdef1')
    await Releases.onTheClock(studio.env, new Date(), 'abcdef1')
    expect(told).toHaveBeenCalledTimes(1)
    expect((await seen(ada)).reports[0]?.stands).toBe('done')
  })

  it('is told again when Reflex did not take it', async () => {
    reflex.refuseWith(() => new Response('away', { status: 503 }))
    await Releases.onTheClock(studio.env, new Date(), 'abcdef1')
    reflex.refuseWith(null)
    await Releases.onTheClock(studio.env, new Date(), 'abcdef1')
    expect([...reflex.versions]).toEqual(['abcdef1'])
  })
})
