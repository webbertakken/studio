// Rules: docs/specs/012-reports/reports.md, What goes along; What never goes along.
import { describe, expect, it, vi } from 'vitest'
import { REPORT_LIMITS } from '../shared/reports/reportsApi'
import { createLastErrors } from './lastErrors'
import { tellableAddress, withoutSecrets } from './withoutSecrets'

const ORIGIN = 'https://studio.test'
const at = new Date('2030-01-02T10:00:00.000Z')
const saidBy = (last: ReturnType<typeof createLastErrors>) => last.all().map(({ said }) => said)

describe('the last errors of a page', () => {
  it('hold a refused call with its status and its words, and hand the answer on whole', async () => {
    const last = createLastErrors(() => at)
    const ask = vi.fn<typeof fetch>(async () =>
      Response.json({ error: 'No machine is free', code: 'conflict' }, { status: 409 }),
    )
    const answer = await last.watched(ask, ORIGIN)('/api/v1/jobs?words=my+secret+harbour', {
      method: 'post',
    })
    expect(await answer.json()).toMatchObject({ code: 'conflict' })
    expect(last.all()).toEqual([
      {
        at: at.toISOString(),
        said: 'POST /api/v1/jobs?words=… answered 409: No machine is free',
      },
    ])
  })

  it('hold a call that never came back, but none that the page itself gave up', async () => {
    const last = createLastErrors()
    const ask = last.watched(async () => {
      throw new TypeError('Failed to fetch')
    }, ORIGIN)
    await expect(ask('/api/v1/me')).rejects.toThrow('Failed to fetch')
    await expect(ask('/api/v1/me', { signal: AbortSignal.abort() })).rejects.toThrow(
      'Failed to fetch',
    )
    expect(saidBy(last)).toEqual(['GET /api/v1/me never came back: Failed to fetch'])
  })

  it('leave out a call that went well', async () => {
    const last = createLastErrors()
    await last.watched(async () => new Response('fine'), ORIGIN)('/api/v1/me')
    expect(last.all()).toEqual([])
  })

  it('hold what nobody caught, with the start of the way there', () => {
    const last = createLastErrors()
    const heard = new Map<string, (event: unknown) => void>()
    last.listen({
      addEventListener: ((name: string, run: (event: unknown) => void) =>
        heard.set(name, run)) as Window['addEventListener'],
    })
    const error = new TypeError('x is not a function')
    error.stack = `TypeError: x is not a function\n${'    at draw (app.js:1:2)\n'.repeat(20)}`
    heard.get('error')?.({ error, message: error.message })
    heard.get('error')?.({ error: null, message: 'ResizeObserver loop limit exceeded' })
    heard.get('unhandledrejection')?.({ reason: 'gone' })
    const [first, second, ...rest] = saidBy(last)
    expect(first?.split('\n')).toEqual([
      'Uncaught TypeError: x is not a function',
      ...Array.from({ length: 5 }, () => 'at draw (app.js:1:2)'),
    ])
    expect([second, rest]).toEqual(['Unhandled gone', []])
  })

  it('hold what the page logged as wrong, and the log still hears all of it', () => {
    const last = createLastErrors()
    const next = vi.fn()
    const sink = last.sink(next)
    sink({ channel: 'trace', scope: 'client', message: 'opened' })
    sink({ channel: 'degraded', scope: 'client', message: 'no sound', error: 'muted' })
    expect(saidBy(last)).toEqual(['[client] no sound: muted'])
    expect(next).toHaveBeenCalledTimes(2)
  })

  it('are the newest twenty, each cut to what a report takes', () => {
    const last = createLastErrors()
    for (let nth = 0; nth < 30; nth += 1) last.say(`${nth} ${'x'.repeat(2000)}`)
    expect(last.all()).toHaveLength(REPORT_LIMITS.errors)
    expect(last.all()[0]?.said.startsWith('10 ')).toBe(true)
    expect(last.all()[0]?.said).toHaveLength(REPORT_LIMITS.said)
  })
})

describe('what never goes along', () => {
  it.each([
    ['Bearer abc.def-123 was refused', 'Bearer … was refused'],
    ['the key sgk_a1b2c3d4e5f6g7h8 is old', 'the key … is old'],
    ['msa_a1b2c3d4e5f6g7h8', '…'],
    ['at https://x.test/?token=abc123&page=2', 'at https://x.test/?token=…&page=2'],
    ['eyJhbGciOi.eyJzdWIi.c2ln is out', '… is out'],
    ['ada@studio.test is a member', '…@… is a member'],
    ['TypeError: day of undefined', 'TypeError: day of undefined'],
  ])('%s', (text, told) => {
    expect(withoutSecrets(text)).toBe(told)
  })

  it('leaves a token and typed words out of an address, and keeps what stands open', () => {
    const told = (address: string) => tellableAddress(address, ORIGIN)
    expect(told('/audition/a1?tab=music&moment=bell')).toBe('/audition/a1?tab=music&moment=bell')
    expect(told('/library?words=old+harbour&item=i1')).toBe('/library?words=…&item=i1')
    expect(told('/invite/abcdef?x=1')).toBe('/invite/…?x=…')
    expect(told('/api/v1/invites/by-token/abcdef')).toBe('/api/v1/invites/by-token/…')
    expect(told('/agents?code=ABCD-EFGH')).toBe('/agents?code=…')
    expect(told('https://elsewhere.test/a')).toBe('https://elsewhere.test/a')
  })
})
