import { afterEach, describe, expect, it, vi } from 'vitest'
import { BrainstormRefusalError, createBrainstormApi, refusalOf } from './brainstormApi'

/** brainstorming.md, States and errors; blueprint A4. */

const calls: { url: string; init: RequestInit | undefined }[] = []
const respond = (status: number, body: unknown) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return new Response(body === undefined ? 'not json' : JSON.stringify(body), { status })
    }),
  )
}

afterEach(() => {
  calls.length = 0
  vi.unstubAllGlobals()
})

const idle = { state: 'idle', error: null }
const query = {
  id: 'q',
  brainstormId: 'b',
  parentId: null,
  kind: 'root',
  title: 'T',
  text: 'T',
  setIndex: 0,
  position: 0,
  parts: { directions: idle, wide: idle, deep: idle, ideas: idle, gallery: idle },
}

describe('createBrainstormApi', () => {
  it('posts a typed query with the session and reads the answer', async () => {
    respond(201, { query: { ...query, kind: 'typed', parentId: 'p' } })
    const created = await createBrainstormApi().ask('b', 'p', 'What next?')
    expect(created.kind).toBe('typed')
    expect(calls[0]?.url).toBe('/api/v1/brainstorm/brainstorms/b/queries')
    expect(calls[0]?.init?.method).toBe('POST')
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ parentId: 'p', text: 'What next?' }))
  })

  it('reads a 202 part answer as writing (blueprint A5)', async () => {
    respond(202, { state: 'writing', directions: [] })
    expect(await createBrainstormApi().writeDirections('q')).toEqual({
      state: 'writing',
      directions: [],
    })
  })

  it('asks for more directions and a shuffled lens with their flags', async () => {
    respond(200, { state: 'done', directions: [] })
    await createBrainstormApi().moreDirections('q')
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ more: true }))
    respond(200, { state: 'done', pictures: [] })
    await createBrainstormApi().shuffle('q', 'deep')
    expect(calls[1]?.init?.body).toBe(JSON.stringify({ lens: 'deep', again: true }))
  })

  it('throws a named refusal with its code (brainstorming.md, States and errors)', async () => {
    respond(429, { error: "Today's words are used up", code: 'wordsBudgetSpent' })
    const refused = await createBrainstormApi()
      .writeIdeas('d')
      .catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(BrainstormRefusalError)
    expect(refusalOf(refused)).toBe('wordsBudgetSpent')
    expect((refused as Error).message).toBe("Today's words are used up")
  })

  it('says in words that the studio is away (information-architecture.md, What a press does)', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    const api = createBrainstormApi()
    await expect(api.unpin('p1')).rejects.toThrow('The studio could not be reached')
    await expect(api.list()).rejects.toThrow('The studio could not be reached')
  })

  it('names the status of a refusal with no body', async () => {
    respond(503, undefined)
    const refused = await createBrainstormApi()
      .budget()
      .catch((error: unknown) => error)
    expect((refused as Error).message).toBe('HTTP 503')
    expect(refusalOf(refused)).toBeNull()
  })

  it('refuses an answer that does not read', async () => {
    respond(200, { brainstorms: [{ id: 1 }] })
    await expect(createBrainstormApi().list()).rejects.toThrow(/The brainstorms/)
  })
})

describe('warm (brainstorming.md, Speed: Warm on arrival)', () => {
  it('posts to /warm and answers how many warm-up jobs were queued', async () => {
    respond(202, { queued: 2 })
    expect(await createBrainstormApi().warm()).toBe(2)
    expect(calls[0]?.url).toBe('/api/v1/brainstorm/warm')
    expect(calls[0]?.init?.method).toBe('POST')
  })
})
