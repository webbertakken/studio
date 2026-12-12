import { describe, expect, it, vi } from 'vitest'
import type {
  BrainstormPicture,
  BrainstormQuery,
  Lens,
  DirectionView,
  Part,
  PartName,
  PartState,
  QueryView,
} from '../types/brainstorm'
import { Expansion, Fold, type ExpansionApi } from './expansion'

/** brainstorming.md, Expanding a query; blueprint A5 ("The order of an expansion"). */

const part = (state: PartState): Part => ({ state, error: state === 'failed' ? 'x' : null })

const query = (id: string, states: Partial<Record<PartName, PartState>> = {}): BrainstormQuery => ({
  id,
  brainstormId: 'b',
  parentId: id === 'q' ? null : 'q',
  kind: id === 'q' ? 'root' : 'deepen',
  title: id,
  text: id,
  setIndex: 0,
  position: 0,
  parts: {
    directions: part(states.directions ?? 'idle'),
    wide: part(states.wide ?? 'idle'),
    deep: part(states.deep ?? 'idle'),
    ideas: part(states.ideas ?? 'idle'),
    gallery: part(states.gallery ?? 'idle'),
  },
})

const picture = (
  id: string,
  slot: Lens,
  position: number,
  state: BrainstormPicture['state'] = 'queued',
): BrainstormPicture => ({
  id,
  queryId: 'q',
  slot,
  position,
  direction: id,
  prompt: id,
  state,
  error: null,
  imagePath: state === 'done' ? `/api/v1/brainstorm/pictures/${id}/image` : null,
  saved: false,
  queuedAt: '2026-11-15T12:00:00.000Z',
})

/** A server that keeps each part's state; a deferred answer lets a test hold a write open. */
function fakeServer(initial: Partial<Record<PartName, PartState>> = {}) {
  const states = new Map<string, PartState>()
  for (const [name, state] of Object.entries(initial)) states.set(`q:${name}`, state)
  const directionIds: string[] = []
  const started: string[] = []
  const stateOf = (id: string, name: PartName) => states.get(`${id}:${name}`) ?? 'idle'
  const view = (): QueryView => ({
    query: query('q', {
      directions: stateOf('q', 'directions'),
      wide: stateOf('q', 'wide'),
      deep: stateOf('q', 'deep'),
    }),
    trail: [{ id: 'q', title: 'q' }],
    directions: directionIds.map((id): DirectionView => ({
      ...query(id, { ideas: stateOf(id, 'ideas') }),
      ideas: [],
    })),
    typed: [],
    pictures: [],
    gallery: [],
  })
  const write = async (id: string, name: PartName, effect?: () => void) => {
    started.push(`${id}:${name}`)
    await Promise.resolve()
    states.set(`${id}:${name}`, 'done')
    effect?.()
    return { state: 'done' as const }
  }
  const api: ExpansionApi = {
    focus: vi.fn(async () => ({ superseded: 0 })),
    view: vi.fn(async () => view()),
    writeDirections: vi.fn(async (id: string) => ({
      ...(await write(id, 'directions', () => directionIds.push('d1', 'd2', 'd3', 'd4'))),
      directions: view().directions.map(({ ideas: _ideas, ...direction }) => direction),
    })),
    writePictures: vi.fn(async (id: string, lens: Lens) => ({
      ...(await write(id, lens)),
      pictures: [],
    })),
    writeIdeas: vi.fn(async (id: string) => ({ ...(await write(id, 'ideas')), ideas: [] })),
  }
  return { api, states, started }
}

const instant = async () => undefined

describe('Expansion.run', () => {
  it('focuses, then asks for directions and both lenses at once, then every direction’s ideas', async () => {
    const { api, started } = fakeServer()
    const view = await Expansion.run(api, { brainstormId: 'b', queryId: 'q' }, { sleep: instant })
    expect(api.focus).toHaveBeenCalledWith('b', 'q')
    expect(started.slice(0, 3).toSorted()).toEqual(['q:deep', 'q:directions', 'q:wide'])
    expect(started.slice(3).toSorted()).toEqual(['d1:ideas', 'd2:ideas', 'd3:ideas', 'd4:ideas'])
    expect(view.directions.every((direction) => direction.parts.ideas.state === 'done')).toBe(true)
  })

  it('asks for nothing already written (a query returned to shows at once)', async () => {
    const { api } = fakeServer({ directions: 'done', wide: 'done', deep: 'done' })
    await Expansion.run(api, { brainstormId: 'b', queryId: 'q' }, { sleep: instant })
    expect(api.writeDirections).not.toHaveBeenCalled()
    expect(api.writePictures).not.toHaveBeenCalled()
  })

  it('never asks for a failed part again by itself (only Retry asks)', async () => {
    const { api } = fakeServer({ wide: 'failed' })
    await Expansion.run(api, { brainstormId: 'b', queryId: 'q' }, { sleep: instant })
    expect(api.writePictures).toHaveBeenCalledTimes(1)
    expect(api.writePictures).toHaveBeenCalledWith('q', 'deep')
  })

  it('reads the view again while another request writes a part, until it leaves writing', async () => {
    const { api, states } = fakeServer({ directions: 'done', deep: 'done' })
    let polls = 0
    const sleep = vi.fn(async () => {
      polls += 1
      if (polls === 2) states.set('q:wide', 'done')
    })
    // The route answered 202: another tab writes the lens.
    vi.mocked(api.writePictures).mockImplementationOnce(async () => {
      states.set('q:wide', 'writing')
      return { state: 'writing', pictures: [] }
    })
    const view = await Expansion.run(api, { brainstormId: 'b', queryId: 'q' }, { sleep })
    expect(sleep).toHaveBeenCalledWith(2000)
    expect(view.query.parts.wide.state).toBe('done')
  })

  it('reports a refused part and carries on with the others', async () => {
    const { api } = fakeServer()
    vi.mocked(api.writePictures).mockImplementation(async (_id, lens) => {
      if (lens === 'wide') throw new Error('wordsTooFast')
      return { state: 'done', pictures: [] }
    })
    const onRefusal = vi.fn()
    await Expansion.run(api, { brainstormId: 'b', queryId: 'q' }, { sleep: instant, onRefusal })
    expect(onRefusal).toHaveBeenCalledWith(
      { queryId: 'q', part: 'wide' },
      new Error('wordsTooFast'),
    )
    expect(api.writeIdeas).toHaveBeenCalledTimes(4)
  })

  it('shows each newer view as parts arrive, and stops once aborted', async () => {
    const { api } = fakeServer()
    const shown: QueryView[] = []
    await Expansion.run(
      api,
      { brainstormId: 'b', queryId: 'q' },
      { sleep: instant, onView: (view) => shown.push(view) },
    )
    expect(shown.length).toBeGreaterThan(3)
    const stop = new AbortController()
    const { api: second } = fakeServer()
    vi.mocked(second.focus).mockImplementation(async () => stop.abort())
    await Expansion.run(
      second,
      { brainstormId: 'b', queryId: 'q' },
      { sleep: instant, signal: stop.signal },
    )
    expect(second.writeDirections).not.toHaveBeenCalled()
  })
})

describe('Expansion.run, speed (brainstorming.md, Speed)', () => {
  it('reads the view while it focuses, not after', async () => {
    const { api } = fakeServer()
    let focused = (): void => undefined
    vi.mocked(api.focus).mockImplementation(
      () => new Promise((resolve) => (focused = () => resolve({ superseded: 0 }))),
    )
    const run = Expansion.run(api, { brainstormId: 'b', queryId: 'q' }, { sleep: instant })
    await Promise.resolve()
    expect(api.view).toHaveBeenCalledTimes(1)
    focused()
    await run
  })

  it('shows every answer as it arrives without reading the view again', async () => {
    const { api } = fakeServer()
    const shown: QueryView[] = []
    const view = await Expansion.run(
      api,
      { brainstormId: 'b', queryId: 'q' },
      { sleep: instant, onView: (next) => shown.push(next) },
    )
    expect(api.view).toHaveBeenCalledTimes(1)
    expect(shown[1]?.directions.map((direction) => direction.id)).toEqual(['d1', 'd2', 'd3', 'd4'])
    expect(view.query.parts.directions.state).toBe('done')
    expect(view.query.parts.wide.state).toBe('done')
  })

  it('folds an answer into the view the caller shows, keeping its fresher picture states', async () => {
    const { api } = fakeServer({ wide: 'done', deep: 'done' })
    const done = picture('w0', 'wide', 0, 'done')
    const current = (): QueryView => ({
      ...shownView,
      pictures: [done],
    })
    let shownView: QueryView = await api.view('q')
    const view = await Expansion.run(
      api,
      { brainstormId: 'b', queryId: 'q' },
      {
        sleep: instant,
        current,
        onView: (next) => {
          shownView = next
        },
      },
    )
    expect(view.pictures).toEqual([done])
    expect(view.directions).toHaveLength(4)
  })
})

describe('Fold', () => {
  const base = (): QueryView => ({
    query: query('q'),
    trail: [{ id: 'q', title: 'q' }],
    directions: [{ ...query('d1'), ideas: [] }],
    typed: [],
    pictures: [picture('d0', 'deep', 0), picture('w0', 'wide', 0, 'done')],
    gallery: [],
  })

  it('replaces a lens’s pictures only, in the order the view reads them', () => {
    const folded = Fold.lens(base(), 'deep', {
      state: 'done',
      pictures: [picture('n1', 'deep', 1), picture('n0', 'deep', 0)],
    })
    expect(folded.pictures.map((each) => each.id)).toEqual(['n0', 'n1', 'w0'])
    expect(folded.query.parts.deep).toEqual({ state: 'done', error: null })
  })

  it('keeps the ideas of directions already shown when directions arrive', () => {
    const idea = {
      id: 'i1',
      queryId: 'd1',
      position: 0,
      title: 'An idea',
      body: 'It works.',
      picture: null,
      saved: false,
    }
    const withIdeas = Fold.ideas(base(), 'd1', { state: 'done', ideas: [idea] })
    expect(withIdeas.directions[0]?.parts.ideas.state).toBe('done')
    const folded = Fold.directions(withIdeas, {
      state: 'done',
      directions: [query('d1', { ideas: 'done' }), query('d2')],
    })
    expect(folded.directions.map((direction) => direction.ideas.length)).toEqual([1, 0])
    expect(folded.query.parts.directions.state).toBe('done')
  })
})
