// @vitest-environment node
// Rules: worker-pool.md, Lending. The object is the real one, in workerd, and so are its sockets.
import { Miniflare } from 'miniflare'
import { rolldown } from 'rolldown'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { worker } from '../../../../../cloudflare.config.ts'
import { MOST_CONNECTIONS } from './road'

/** Hands a request on to the object, with what the route says of it in its address. */
const FRONT = `
export { LendingRoad } from ${JSON.stringify(new URL('./LendingRoad.ts', import.meta.url).pathname)}
export default { fetch(request, env) {
  const { pathname } = new URL(request.url)
  const [, worker, ...end] = pathname.split('/')
  const headers = new Headers(request.headers)
  headers.set('X-Worker-Id', worker)
  headers.set('X-Road-End', end.join('/'))
  const road = env.ROAD.get(env.ROAD.idFromName('main'))
  return road.fetch('https://road/', { method: request.method, headers })
} }`

let runtime: Miniflare
const open: End[] = []

beforeAll(async () => {
  const bundle = await rolldown({
    input: 'front',
    external: ['cloudflare:workers'],
    plugins: [
      {
        name: 'front',
        resolveId: (id) => (id === 'front' ? id : null),
        load: (id) => (id === 'front' ? FRONT : null),
      },
    ],
  })
  const { output } = await bundle.generate({ format: 'esm' })
  runtime = new Miniflare({
    enableDevRegistry: false,
    workers: [
      {
        config: {
          name: 'road',
          compatibilityDate: worker.compatibilityDate,
          exports: { LendingRoad: { type: 'durable-object', storage: 'sqlite' } },
          env: { ROAD: { type: 'durable-object', worker: 'road', exportName: 'LendingRoad' } },
          manifest: {
            mainModule: 'index.js',
            modules: { 'index.js': { type: 'esm', contents: output[0].code } },
          },
        },
      },
    ],
  })
  await runtime.ready
})
afterAll(() => runtime.dispose())
afterEach(async () => {
  for (const end of open.splice(0)) end.close()
  // The next test finds no main that waits.
  for (let there = true; there;) there = (await enter('nobody/lend')).status !== 503
})

/** One end of the road: what it hears, and how it ended. */
interface End {
  readonly status: number
  /** Bytes as their numbers. */
  readonly heard: (string | number[])[]
  /** Why the studio ended it. */
  readonly ended: () => string | undefined
  readonly send: (data: string | Uint8Array<ArrayBuffer>) => void
  readonly close: () => void
}

async function enter(end: string): Promise<End | { status: number; code: string }> {
  const answer = await runtime.dispatchFetch(`http://road/${end}`, {
    headers: { Upgrade: 'websocket' },
  })
  const socket = answer.webSocket
  if (!socket) return { status: answer.status, ...((await answer.json()) as { code: string }) }
  const heard: (string | number[])[] = []
  let ended: string | undefined
  socket.addEventListener('message', ({ data }) => {
    const frame = typeof data === 'string' && data.startsWith('{"ended"') ? data : undefined
    if (frame !== undefined) ended = (JSON.parse(frame) as { ended: string }).ended
    else heard.push(typeof data === 'string' ? data : [...new Uint8Array(data)])
  })
  socket.accept()
  const it: End = {
    status: answer.status,
    heard,
    ended: () => ended,
    send: (data) => socket.send(data),
    close: () => {
      if (ended === undefined) socket.close()
      ended ??= 'here'
    },
  }
  open.push(it)
  return it
}
const entered = async (end: string): Promise<End> => {
  const it = await enter(end)
  if (!('heard' in it)) throw new Error(`turned away: ${it.code}`)
  return it
}

/** A lender and its main, joined. */
async function joined(waits: End, lender = 'jj') {
  const theirs = await entered(`${lender}/lend`)
  await vi.waitFor(() => expect(waits.heard.length).toBeGreaterThan(0))
  const told = JSON.parse(String(waits.heard.pop())) as { open: string; lender: string }
  expect(told.lender).toBe(lender)
  const mine = await entered(`main/main/${told.open}`)
  await vi.waitFor(() => expect(theirs.heard.splice(0)).toEqual(['{"joined":true}']))
  await vi.waitFor(() => expect(mine.heard.splice(0)).toEqual(['{"joined":true}']))
  return { theirs, mine, connection: told.open }
}

describe('the road between two machines', () => {
  it('joins a connection of each, and passes on what they say, in order', async () => {
    const waits = await entered('main/main')
    const { theirs, mine } = await joined(waits)
    const large = new Uint8Array(1024 * 1024).fill(7)
    theirs.send(new Uint8Array([1, 2, 3]))
    theirs.send(large)
    theirs.send('{"taken":5}')
    mine.send(new Uint8Array([9]))
    await vi.waitFor(() => expect(mine.heard).toHaveLength(3))
    expect(mine.heard[0]).toEqual([1, 2, 3])
    expect(mine.heard[1]).toEqual([...large])
    expect(mine.heard[2]).toBe('{"taken":5}')
    await vi.waitFor(() => expect(theirs.heard).toEqual([[9]]))
  })

  it('keeps connections apart, of one lender and of two', async () => {
    const waits = await entered('main/main')
    const ends = [await joined(waits), await joined(waits), await joined(waits, 'other')]
    for (const [n, { theirs }] of ends.entries()) theirs.send(`from ${n}`)
    await vi.waitFor(() =>
      expect(ends.map(({ mine }) => mine.heard)).toEqual([['from 0'], ['from 1'], ['from 2']]),
    )
  })

  it.each(['theirs', 'mine'] as const)('ends the other when %s ends', async (first) => {
    const waits = await entered('main/main')
    const ends = await joined(waits)
    ends[first].close()
    const other = first === 'theirs' ? ends.mine : ends.theirs
    await vi.waitFor(() => expect(other.ended()).toBe('left'))
    expect(waits.ended()).toBeUndefined()
  })

  it('turns a lender away while the main does not wait', async () => {
    expect(await enter('jj/lend')).toEqual({ status: 503, code: 'main-away', error: 'main-away' })
  })

  it('has one main that waits: one that comes back takes the place of the first', async () => {
    const before = await entered('main/main')
    const now = await entered('main/main')
    await vi.waitFor(() => expect(before.ended()).toBe('replaced'))
    await joined(now)
  })

  it('answers a sign of life, and passes none on', async () => {
    const waits = await entered('main/main')
    const { theirs, mine } = await joined(waits)
    for (const end of [waits, theirs]) end.send('ping')
    await vi.waitFor(() => expect([waits.heard, theirs.heard]).toEqual([['pong'], ['pong']]))
    waits.send('anything else')
    theirs.send('last')
    await vi.waitFor(() => expect(mine.heard).toEqual(['last']))
  })

  it('gives a connection to nobody twice, and none that it does not have', async () => {
    const waits = await entered('main/main')
    const { connection } = await joined(waits)
    for (const id of [connection, 'another']) {
      expect(await enter(`main/main/${id}`)).toMatchObject({ status: 404 })
    }
  })

  // The studio holds nothing for an end that is not there yet.
  it('ends a lender that speaks before it is joined', async () => {
    await entered('main/main')
    const early = await entered('jj/lend')
    early.send(new Uint8Array([1]))
    await vi.waitFor(() => expect(early.ended()).toBe('nobody-there'))
  })

  it('has no more than sixteen connections of one lender', async () => {
    await entered('main/main')
    for (let n = 0; n < MOST_CONNECTIONS; n += 1) await entered('jj/lend')
    expect(await enter('jj/lend')).toMatchObject({ status: 429, code: 'too-many' })
    await entered('other/lend')
  })

  it('ends all of a lender that may lend no more, and of no other', async () => {
    const waits = await entered('main/main')
    const [gone, stays] = [await joined(waits), await joined(waits, 'other')]
    await runtime.dispatchFetch('http://road/jj', { method: 'DELETE' })
    await vi.waitFor(() => expect(gone.theirs.ended()).toBe('not-allowed'))
    await vi.waitFor(() => expect(gone.mine.ended()).toBe('left'))
    stays.theirs.send('still here')
    await vi.waitFor(() => expect(stays.mine.heard).toEqual(['still here']))
  })
})
