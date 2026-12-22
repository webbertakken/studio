// Rules: information-architecture.md (Explore): one maker's run of the same thing is one stack on the wall.
import { describe, expect, it } from 'vitest'
import type { LibraryItem } from './library'
import { Bursts } from './libraryBursts'

const item = (id: string, madeAt: string, overrides: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  kind: 'picture',
  title: 'words',
  prompt: 'A tiny 10x10 pixel sprite of a door',
  maker: { id: 'u1', name: 'Ada' },
  project: '__prototype__',
  model: null,
  machine: null,
  madeAt: `2026-12-20T${madeAt}:00.000Z`,
  asset: `a/${id}`,
  file: `/files/${id}`,
  face: `/faces/${id}`,
  width: null,
  height: null,
  wantsPoster: false,
  ...overrides,
})

const shape = (bursts: ReturnType<typeof Bursts.of>) =>
  bursts.map((burst) => burst.members.map((member) => member.id).join(' '))

describe('Bursts', () => {
  it('stacks one maker’s works that begin with the same five words, newest on top', () => {
    const bursts = Bursts.of([
      item('c', '12:00', { prompt: 'A tiny 10x10  pixel sprite of a cat' }),
      item('b', '11:00'),
      item('a', '10:00', { prompt: 'a TINY 10x10 pixel sprite, large' }),
      item('z', '09:00', { prompt: 'A red fox' }),
    ])
    expect(shape(bursts)).toEqual(['c b a', 'z'])
    expect(bursts[0]?.lead.id).toBe('c')
    expect(bursts[0]?.until).toBe('2026-12-20T10:00:00.000Z')
  })

  it('keeps a burst whole when somebody else made something in between', () => {
    const other = { maker: { id: 'u2', name: 'Bo' } }
    expect(
      shape(Bursts.of([item('c', '12:00'), item('x', '11:30', other), item('b', '11:00')])),
    ).toEqual(['c b', 'x'])
  })

  it('starts a new stack after three hours without one, for another kind, or without words', () => {
    expect(shape(Bursts.of([item('b', '12:00'), item('a', '08:59')]))).toEqual(['b', 'a'])
    expect(shape(Bursts.of([item('b', '12:00'), item('a', '12:00', { kind: 'song' })]))).toEqual([
      'b',
      'a',
    ])
    const wordless = { kind: 'model', prompt: null } as const
    expect(shape(Bursts.of([item('b', '12:00', wordless), item('a', '11:59', wordless)]))).toEqual([
      'b',
      'a',
    ])
    const apps = { maker: null }
    expect(shape(Bursts.of([item('b', '12:00', apps), item('a', '11:59', apps)]))).toEqual(['b a'])
  })

  it('joins the next page’s part of a burst to the stack it belongs to', () => {
    const first = Bursts.of([item('d', '12:00'), item('c', '11:00')])
    const next = Bursts.of([item('b', '10:00'), item('z', '09:30', { prompt: 'A red fox' })])
    expect(shape(Bursts.join(first, next))).toEqual(['d c b', 'z'])
    expect(shape(first)).toEqual(['d c'])
  })
})
