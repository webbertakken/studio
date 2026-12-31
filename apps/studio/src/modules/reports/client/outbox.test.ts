// Rules: docs/specs/012-reports/reports.md, On its way.
import { describe, expect, it, vi } from 'vitest'
import type { ApiResult } from '../../../client/api'
import type { ReportSent } from '../../../shared/reports/reportsApi'
import { createOutbox, type OutboxStore, type Waiting } from './outbox'

const report = (id: string): ReportSent => ({ id, kind: 'bug', title: 'It jumps' })
const ok: ApiResult<unknown> = { ok: true, value: null }
const refused = (status: number): ApiResult<unknown> => ({
  ok: false,
  status,
  error: { error: 'Not now', code: 'unavailable' },
})

const memory = (): OutboxStore & { readonly rows: Map<string, Waiting> } => {
  const rows = new Map<string, Waiting>()
  return {
    rows,
    all: async () => [...rows.values()],
    put: async (one) => void rows.set(one.id, one),
    remove: async (id) => void rows.delete(id),
  }
}

describe('a report on its way', () => {
  it('leaves the device once the studio has it', async () => {
    const store = memory()
    const send = vi.fn(async () => {
      expect(store.rows.size).toBe(1)
      return ok
    })
    const outbox = createOutbox(send, store)
    expect(await outbox.send(report('report-1'), 'ada')).toEqual({ is: 'sent' })
    expect([store.rows.size, outbox.waiting()]).toEqual([0, 0])
  })

  it.each([0, 401, 429, 503])('waits when the answer is %i, and goes out later', async (status) => {
    const store = memory()
    let answer = refused(status)
    const outbox = createOutbox(async () => answer, store)
    expect(await outbox.send(report('report-1'), 'ada')).toEqual({ is: 'waiting', isKept: true })
    expect(outbox.waiting()).toBe(1)

    answer = ok
    await createOutbox(async () => answer, store).flush('ada')
    expect(store.rows.size).toBe(0)
  })

  it('is handed back with the reason when it can never go through', async () => {
    const store = memory()
    const outbox = createOutbox(async () => refused(400), store)
    expect(await outbox.send(report('report-1'), 'ada')).toEqual({ is: 'refused', why: 'Not now' })
    expect(store.rows.size).toBe(0)
  })

  it('waits in the page when the device keeps nothing', async () => {
    const fails = async () => {
      throw new Error('blocked')
    }
    const store: OutboxStore = { all: fails, put: fails, remove: fails }
    let answer = refused(0)
    const send = vi.fn(async () => answer)
    const outbox = createOutbox(send, store)
    expect(await outbox.send(report('report-1'), 'ada')).toEqual({ is: 'waiting', isKept: false })
    answer = ok
    await outbox.flush('ada')
    expect(send).toHaveBeenCalledTimes(2)
    expect(outbox.waiting()).toBe(0)
  })

  it('is never sent in the name of somebody else', async () => {
    const store = memory()
    await createOutbox(async () => refused(0), store).send(report('report-1'), 'ada')
    const send = vi.fn(async () => ok)
    await createOutbox(send, store).flush('ben')
    expect(send).not.toHaveBeenCalled()
    expect(store.rows.size).toBe(1)
  })
})
