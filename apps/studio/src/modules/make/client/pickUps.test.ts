// Rules: information-architecture.md (Make: nothing open, Pick up again).
import { describe, expect, it } from 'vitest'
import type { LibraryItem } from '../../../shared/library'
import { Bursts } from '../../../shared/libraryBursts'
import type { PlaygroundImage } from '../../../shared/types/playground'
import { makeSearchOf } from './address'
import { pickUpsOf } from './pickUps'

const image = (id: string, overrides: Partial<PlaygroundImage> = {}): PlaygroundImage => ({
  id,
  parentId: null,
  origin: 'generate',
  prompt: `A ${id}`,
  role: 'generate',
  modelId: 'z-image-turbo',
  route: 'local',
  status: 'done',
  error: null,
  asset: null,
  picturePath: `/pictures/${id}`,
  width: 1184,
  height: 880,
  estimateMicroUsd: 0,
  shape: null,
  startedAt: null,
  createdAt: '2026-12-12T09:00:00Z',
  ...overrides,
})

const item = (id: string, overrides: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  kind: 'song',
  title: 'Harbour lights',
  prompt: 'a calm harbour at night',
  maker: { id: 'me', name: 'me' },
  project: '__prototype__',
  model: null,
  machine: null,
  madeAt: '2026-12-12T09:30:00Z',
  asset: 'a',
  file: '/f',
  face: '/face',
  width: null,
  height: null,
  wantsPoster: false,
  ...overrides,
})

describe('pickUpsOf', () => {
  it('lists the newest works of every kind, a picture and its versions once', () => {
    const works = pickUpsOf(
      [
        image('harbour'),
        image('fog', { parentId: 'harbour', createdAt: '2026-12-12T10:00:00Z' }),
        image('fox', { createdAt: '2026-12-12T08:00:00Z' }),
      ],
      Bursts.of([
        item('song.b'),
        item('song.a', { madeAt: '2026-12-12T09:20:00Z' }),
        item('picture.fog', { kind: 'picture' }),
      ]),
      4,
    )

    expect(works.map(({ title, detail, opens }) => ({ title, detail, opens }))).toEqual([
      { title: 'A harbour', detail: '2 versions', opens: { v: 'fog' } },
      { title: 'Harbour lights', detail: '2 takes', opens: { mode: 'music' } },
      { title: 'A fox', detail: null, opens: { v: 'fox' } },
    ])
  })

  it('holds as many as asked', () => {
    const images = ['a', 'b', 'c'].map((id) => image(id))

    expect(pickUpsOf(images, [], 2)).toHaveLength(2)
  })

  it('says what is still being made, by the last picture that landed', () => {
    const [started, changed] = pickUpsOf(
      [
        image('new', { status: 'pending', picturePath: null, createdAt: '2026-12-12T11:00:00Z' }),
        image('old'),
        image('next', {
          parentId: 'old',
          status: 'pending',
          picturePath: null,
          createdAt: '2026-12-12T10:00:00Z',
        }),
      ],
      [],
      4,
    )

    expect(started).toMatchObject({ detail: 'Making it', picture: undefined, opens: { v: 'new' } })
    expect(changed).toMatchObject({
      detail: 'Making version 2',
      picture: { id: 'old' },
      opens: { v: 'next' },
    })
  })

  it('opens the last picture that landed when a later version failed, and leaves out what never landed', () => {
    const works = pickUpsOf(
      [
        image('old'),
        image('broken', { parentId: 'old', status: 'failed', picturePath: null }),
        image('never', { status: 'failed', picturePath: null }),
      ],
      [],
      4,
    )

    expect(works.map(({ opens }) => opens)).toEqual([{ v: 'old' }])
  })
})

describe('makeSearchOf', () => {
  it.each([
    ['picture.a', { v: 'a' }],
    ['drawing.a', { mode: 'svg', run: 'a' }],
    ['model.a', { mode: '3d', run: 'a' }],
    ['sound.a', { mode: 'sound' }],
    ['song.a', { mode: 'music' }],
    ['run.a', null],
  ])('opens %s where it was made', (id, opens) => {
    expect(makeSearchOf({ id })).toEqual(opens)
  })
})
