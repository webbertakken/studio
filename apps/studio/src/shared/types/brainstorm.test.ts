import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installTelemetrySink } from '../../test/telemetrySink'
import {
  BrainstormAnswer,
  readBrainstormRefusal,
  refusalCodeOf,
  type BrainstormPicture,
  type BrainstormQuery,
} from './brainstorm'

const idle = { state: 'idle', error: null }

const query = (over: Partial<Record<keyof BrainstormQuery, unknown>> = {}) => ({
  id: 'q1',
  brainstormId: 'b1',
  parentId: null,
  kind: 'root',
  title: 'A high street',
  text: 'How can a small town make its high street lively again?',
  setIndex: 0,
  position: 0,
  parts: { directions: idle, wide: idle, deep: idle, ideas: idle, gallery: idle },
  ...over,
})

const picture = (over: Partial<Record<keyof BrainstormPicture, unknown>> = {}) => ({
  id: 'p1',
  queryId: 'q1',
  slot: 'wide',
  position: 0,
  direction: 'Market stalls',
  prompt: 'A street market at dusk',
  state: 'queued',
  error: null,
  imagePath: null,
  saved: false,
  queuedAt: '2026-11-14T12:00:00.000Z',
  ...over,
})

let sink: ReturnType<typeof installTelemetrySink>
beforeEach(() => {
  sink = installTelemetrySink()
})
afterEach(() => sink.uninstall())

describe('BrainstormAnswer', () => {
  it('reads a query view with its directions, ideas and pictures (brainstorming.md, Vocabulary)', () => {
    const decoded = BrainstormAnswer.view({
      view: {
        query: query(),
        trail: [{ id: 'q1', title: 'A high street' }],
        directions: [
          {
            ...query({ id: 'd1', parentId: 'q1', kind: 'broaden' }),
            ideas: [
              {
                id: 'i1',
                queryId: 'd1',
                position: 0,
                title: 'Pop-up shops',
                body: 'Empty shops lent for a month.',
                picture: picture({ id: 'p9', slot: 'idea' }),
                saved: true,
              },
            ],
          },
        ],
        typed: [],
        pictures: [picture()],
        gallery: [],
      },
    })
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.value.view.directions[0]?.ideas[0]?.picture?.slot).toBe('idea')
  })

  it('drops a direction of a newer kind from a list, logged once (brainstorming.md, Vocabulary)', () => {
    const decoded = BrainstormAnswer.directions({
      state: 'done',
      directions: [query({ id: 'd1', kind: 'broaden' }), query({ id: 'd2', kind: 'sideways' })],
    })
    expect(decoded.ok && decoded.value.directions.map((each) => each.id)).toEqual(['d1'])
    sink.expectTelemetry({ channel: 'degraded', scope: 'codec' })
  })

  it('drops a picture of a newer state or slot from a list', () => {
    const decoded = BrainstormAnswer.pictures({
      state: 'done',
      pictures: [
        picture(),
        picture({ id: 'p2', state: 'dreaming' }),
        picture({ id: 'p3', slot: 'x' }),
      ],
    })
    expect(decoded.ok && decoded.value.pictures.map((each) => each.id)).toEqual(['p1'])
  })

  it('reads an idea whose picture is of a newer state as having none', () => {
    const decoded = BrainstormAnswer.ideas({
      state: 'done',
      ideas: [
        {
          id: 'i1',
          queryId: 'd1',
          position: 0,
          title: 'T',
          body: 'B',
          picture: picture({ state: 'dreaming' }),
          saved: false,
        },
      ],
    })
    expect(decoded.ok && decoded.value.ideas[0]?.picture).toBeNull()
  })

  it('drops a saved resource of a newer kind and keeps the others', () => {
    const decoded = BrainstormAnswer.brainstorm({
      brainstorm: {
        id: 'b1',
        title: 'A high street',
        rootQueryId: 'q1',
        focusQueryId: 'q1',
        pictureStyle: 'illustration',
        pictureModelId: null,
        galleryAngles: 16,
        queryCount: 1,
        pins: [{ id: 'n1', queryId: 'q1', view: 'map', text: 'T', directionTitles: ['A'] }],
        saved: [
          { id: 's1', kind: 'picture', picture: picture() },
          { id: 's2', kind: 'video', video: {} },
        ],
      },
    })
    expect(decoded.ok && decoded.value.brainstorm.saved.map((each) => each.id)).toEqual(['s1'])
  })

  it('refuses a single query of a newer kind', () => {
    expect(BrainstormAnswer.query({ query: query({ kind: 'sideways' }) }).ok).toBe(false)
  })

  it('refuses a malformed list entry rather than dropping it', () => {
    expect(BrainstormAnswer.pictures({ state: 'done', pictures: [{ id: 3 }] }).ok).toBe(false)
  })
})

describe('readBrainstormRefusal', () => {
  it('reads a named refusal (brainstorming.md, States and errors)', () => {
    const refusal = readBrainstormRefusal({ error: 'Too fast', code: 'wordsTooFast' })
    expect(refusal).toEqual({ error: 'Too fast', code: 'wordsTooFast' })
    expect(refusalCodeOf(refusal.code)).toBe('wordsTooFast')
  })

  it('reads an unnamed or unreadable refusal', () => {
    expect(readBrainstormRefusal({ error: 'not found' })).toEqual({
      error: 'not found',
      code: null,
    })
    expect(readBrainstormRefusal('nope').code).toBeNull()
    expect(refusalCodeOf('somethingNew')).toBeNull()
  })
})
