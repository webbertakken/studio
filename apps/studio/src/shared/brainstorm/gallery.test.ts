import { describe, expect, it, vi } from 'vitest'
import type { BrainstormPicture, QueryView } from '../types/brainstorm'
import { Fold } from './expansion'
import { Gallery, type AnglesAnswer, type GalleryApi } from './gallery'

/** brainstorming.md, Gallery view. */

const take = (
  position: number,
  state: BrainstormPicture['state'] = 'queued',
): BrainstormPicture => ({
  id: `t${position}`,
  queryId: 'q',
  slot: 'gallery',
  position,
  direction: `Angle ${Math.floor(position / 2)}`,
  prompt: `Scene ${position}`,
  state,
  error: null,
  imagePath: null,
  saved: false,
  queuedAt: '2026-11-18T12:00:00.000Z',
})

const takes = (count: number) => Array.from({ length: count }, (_, position) => take(position))
const done = (count: number): AnglesAnswer => ({ state: 'done', pictures: takes(count) })

/** An API answering each ask in turn. */
const apiAnswering = (...answers: ReadonlyArray<AnglesAnswer | Error>) => {
  const writeAngles = vi.fn<GalleryApi['writeAngles']>()
  for (const each of answers)
    writeAngles.mockImplementationOnce(async () => {
      if (each instanceof Error) throw each
      return each
    })
  return { writeAngles }
}

const noSleep = async () => {}

describe('Gallery.run', () => {
  it('asks for angles until the slider’s count is written, showing each batch', async () => {
    const api = apiAnswering(done(16), done(32))
    const shown: number[] = []
    const result = await Gallery.run(
      api,
      { queryId: 'q', angles: 16 },
      { onTakes: (pictures) => shown.push(pictures.length), sleep: noSleep },
    )
    expect(api.writeAngles.mock.calls).toEqual([
      ['q', 16],
      ['q', 16],
    ])
    expect(shown).toEqual([16, 32])
    expect(result).toHaveLength(32)
  })

  it('asks once when the takes are stored already', async () => {
    const api = apiAnswering(done(48))
    await Gallery.run(api, { queryId: 'q', angles: 24 }, { sleep: noSleep })
    expect(api.writeAngles).toHaveBeenCalledTimes(1)
  })

  it('waits and asks again while another request writes', async () => {
    const api = apiAnswering({ state: 'writing', pictures: [] }, done(32))
    const sleep = vi.fn(noSleep)
    await Gallery.run(api, { queryId: 'q', angles: 16 }, { sleep })
    expect(sleep).toHaveBeenCalledTimes(1)
    expect(api.writeAngles).toHaveBeenCalledTimes(2)
  })

  it('stops at a refusal and names it, keeping what was written', async () => {
    const refusal = new Error('wordsBudgetSpent')
    const api = apiAnswering(done(16), refusal)
    const onRefusal = vi.fn()
    const result = await Gallery.run(
      api,
      { queryId: 'q', angles: 32 },
      { onRefusal, sleep: noSleep },
    )
    expect(onRefusal).toHaveBeenCalledWith({ queryId: 'q', part: 'gallery' }, refusal)
    expect(result).toHaveLength(16)
  })

  it('stops when a done answer did not grow, so it never loops', async () => {
    const api = apiAnswering(done(16), done(16))
    await Gallery.run(api, { queryId: 'q', angles: 32 }, { sleep: noSleep })
    expect(api.writeAngles).toHaveBeenCalledTimes(2)
  })

  it('stops when the operator moves on', async () => {
    const stop = new AbortController()
    const api = apiAnswering()
    api.writeAngles.mockImplementationOnce(async () => {
      stop.abort()
      return done(16)
    })
    const onTakes = vi.fn()
    await Gallery.run(
      api,
      { queryId: 'q', angles: 32 },
      { onTakes, signal: stop.signal, sleep: noSleep },
    )
    expect(api.writeAngles).toHaveBeenCalledTimes(1)
    expect(onTakes).not.toHaveBeenCalled()
  })
})

describe('Fold', () => {
  const view = (): QueryView => ({
    query: {
      id: 'q',
      brainstormId: 'b',
      parentId: null,
      kind: 'root',
      title: 'q',
      text: 'q',
      setIndex: 0,
      position: 0,
      parts: {
        directions: { state: 'done', error: null },
        wide: { state: 'done', error: null },
        deep: { state: 'done', error: null },
        ideas: { state: 'idle', error: null },
        gallery: { state: 'idle', error: null },
      },
    },
    trail: [],
    directions: [],
    typed: [],
    pictures: [],
    gallery: [take(0)],
  })

  it('shows the Gallery’s takes as answered, its part done', () => {
    const folded = Fold.gallery(view(), takes(16))
    expect(folded.gallery).toHaveLength(16)
    expect(folded.query.parts.gallery).toEqual({ state: 'done', error: null })
  })

  it('freshens the takes’ states with the rest', () => {
    const folded = Fold.statuses(view(), [
      { id: 't0', state: 'done', error: null, imagePath: '/api/v1/brainstorm/pictures/t0/image' },
    ])
    expect(folded.gallery[0]?.state).toBe('done')
  })
})
