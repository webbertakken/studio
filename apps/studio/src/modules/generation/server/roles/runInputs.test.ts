// Rules: generation-queue.md (Run inputs, Retry): an input's address carries a key only its worker is told; a job
// queued again fetches its inputs from the studio as it is now.
import { describe, expect, it } from 'vitest'
import { RunInputs } from './runInputs'

const ORIGIN = 'https://studio.takken.io'
const KEY = '0123456789abcdef0123456789abcdef'
const RUN = { gameId: 'p', runId: 'r1' }

describe('RunInputs', () => {
  it('places an input under a key of its own, which its address carries', () => {
    const first = RunInputs.place(`${ORIGIN}/`, RUN, 'picture')
    const second = RunInputs.place(ORIGIN, RUN, 'picture')
    const file = first.url.split('/').at(-1) ?? ''

    expect(first.url).toMatch(
      /^https:\/\/studio\.takken\.io\/api\/v1\/playground\/run-input\/r1\/picture-[0-9a-f]{32}$/,
    )
    expect(first.storageKey).toBe(`p/run-inputs/r1-${file}`)
    expect(second.storageKey).not.toBe(first.storageKey)
    expect(RunInputs.storageKey({ gameId: 'p', maker: 'member:m' }, 'r1', file)).toBe(
      first.storageKey,
    )
  })

  it('finds an input without a key only for a job whose row keeps no maker', () => {
    expect(RunInputs.storageKey({ gameId: 'p', maker: null }, 'r1', 'mask')).toBe(
      'p/run-inputs/r1-mask',
    )
    expect(RunInputs.storageKey({ gameId: 'p', maker: 'member:m' }, 'r1', 'mask')).toBeNull()
  })

  it.each(['secret', 'picture-', `picture-${KEY}0`, `picture-${KEY.toUpperCase()}`, ''])(
    'finds no input called "%s"',
    (file) => {
      expect(RunInputs.storageKey({ gameId: 'p', maker: null }, 'r1', file)).toBeNull()
    },
  )

  it("points a task's inputs at the studio's origin, each with the key it has", () => {
    const task = JSON.stringify({
      kind: 'image',
      initImageUrl: 'https://studio.minis.gg/playground/api/run-input/r1/picture',
      refImageUrl: `https://old.test/api/v1/playground/run-input/r1/picture-${KEY}`,
      maskUrl: 'https://studio.minis.gg/playground/api/run-input/r1/mask',
    })

    expect(JSON.parse(RunInputs.at(task, ORIGIN) ?? '')).toEqual({
      kind: 'image',
      initImageUrl: `${ORIGIN}/api/v1/playground/run-input/r1/picture`,
      refImageUrl: `${ORIGIN}/api/v1/playground/run-input/r1/picture-${KEY}`,
      maskUrl: `${ORIGIN}/api/v1/playground/run-input/r1/mask`,
    })
  })

  it('leaves the addresses out of a task that is read', () => {
    const { url } = RunInputs.place(ORIGIN, RUN, 'picture')
    const task = JSON.stringify({ kind: 'mesh', imageUrl: url, seed: 1 })

    expect(RunInputs.leftOut(task)).toBe('{"kind":"mesh","seed":1}')
  })

  it.each([RunInputs.leftOut, (task: string | null) => RunInputs.at(task, ORIGIN)])(
    'leaves other URLs, and a task that is not a JSON object, as they are',
    (change) => {
      const asset = JSON.stringify({
        kind: 'image',
        initImageUrl: 'https://cdn.test/a/latest.webp',
      })
      for (const task of [asset, 'not json', '[1]', 'null', null]) expect(change(task)).toBe(task)
    },
  )

  it("takes an address out of a worker's words", () => {
    const { url } = RunInputs.place(ORIGIN, RUN, 'picture')

    expect(RunInputs.unsaid(`downloading reference image ${url} -> /tmp/a.png: timed out`)).toBe(
      'downloading reference image its input -> /tmp/a.png: timed out',
    )
    expect(RunInputs.unsaid('out of memory')).toBe('out of memory')
  })
})
