// Rules: audition.md, Sounds: the same words again, begun from the sound in hand unless the slider stands at its end, and
// other words are made on a machine, ten at a time; a silent, static or cut sound is made anew; what is under way goes on
// when the game is opened again.
import { describe, expect, it, vi } from 'vitest'
import { AnotherTry } from '../../../shared/audition/anotherTry'
import type { NewTake, SoundIdea, Take } from '../../../shared/audition/auditionApi'
import { Wav } from '../../../shared/audition/ear/wav'
import { readSheet } from '../../../shared/audition/harbourLights.fixture'
import type { MadeSound } from '../../../shared/audition/soundChoice'
import { createSoundMaker, type SoundJob, type SoundOrder } from './soundMaker'

const RATE = 8000
/** A struck tone that dies away. */
const struck = Wav.write({
  rate: RATE,
  samples: Float32Array.from(
    { length: RATE },
    (_, index) => Math.exp(-index / 300) * Math.sin(index / 3) * 0.5,
  ),
})
const silence = Wav.write({ rate: RATE, samples: new Float32Array(RATE) })

const rope: SoundIdea = { name: 'Rope on wood', prompt: 'A wet rope thrown on planks.' }
const source = { take: `${'a'.repeat(64)}.wav`, semitones: 0, stretch: 1 }
const row = { id: 'row', way: 'again' as const, from: 'Rope on wood', source, at: 7 }
const asked = { moment: 'boat.docks', row, from: rope, names: ['Rope on wood'] }
const askedWords = { ...asked, row: { ...row, way: 'words' as const, far: 0.9 } }

/** A studio whose queue has done every job at once, unless a test says otherwise. */
const studioOf = (keeps: { rows: unknown } = { rows: [] }) => {
  const sheet = readSheet()
  let jobs = 0
  const queue = vi.fn(async (_order: SoundOrder) => ({
    ok: true as const,
    value: `job${(jobs += 1)}`,
  }))
  const look = vi.fn(
    async (_job: string): Promise<{ ok: true; value: SoundJob } | { ok: false; why: string }> => ({
      ok: true,
      value: { status: 'done' },
    }),
  )
  const fetched = vi.fn(async (_job: string) => ({ ok: true as const, value: struck }))
  const ideas = vi.fn(
    async (
      _moment: string,
      _from: SoundIdea,
      _far: number,
    ): Promise<{ ok: true; value: SoundIdea[] } | { ok: false; why: string }> => ({
      ok: true,
      value: Array.from({ length: 10 }, (_, index) => ({
        name: `Oar ${index}`,
        prompt: `An oar, ${index}`,
      })),
    }),
  )
  const file = vi.fn(async ({ place }: NewTake) => ({
    ok: true as const,
    value: `${String(place).padStart(64, '0')}.wav`,
  }))
  const arrived = vi.fn((_moment: string, _sound: MadeSound, _take: Take) => undefined)
  const say = vi.fn((_words: string) => undefined)
  const cancel = vi.fn(async (_job: string) => undefined)
  let seeds = 0
  const maker = createSoundMaker({
    ideas,
    queue,
    look,
    fetch: fetched,
    cancel,
    file,
    wait: () => new Promise((resolve) => setTimeout(resolve)),
    seed: () => (seeds += 1),
    kept: {
      read: () => keeps.rows,
      write: (rows) => {
        keeps.rows = rows
      },
    },
    momentOf: (id) => sheet.moments.find((one) => one.id === id),
    arrived,
    say,
  })
  maker.open()
  const idle = () => vi.waitFor(() => expect(maker.get().rows).toEqual([]), { interval: 1 })
  return { maker, queue, look, fetched, ideas, file, arrived, say, cancel, keeps, idle }
}

describe('the same words, another try', () => {
  it('makes ten with the same words, each from another beginning', async () => {
    const { maker, queue, arrived, idle } = studioOf()
    await maker.ten({ ...asked, names: ['Rope on wood', 'Rope on wood, try 2', 'Oar, try 9'] })
    await idle()

    const orders = queue.mock.calls.map(([order]) => order)
    expect(orders).toHaveLength(10)
    expect(new Set(orders.map(({ prompt }) => prompt))).toEqual(new Set([rope.prompt]))
    expect(new Set(orders.map(({ seed }) => seed)).size).toBe(10)
    expect(orders[0]).toMatchObject({ seconds: 0.6, loop: false })
    expect(arrived.mock.calls.map(([, sound]) => sound.name).slice(0, 2)).toEqual([
      'Rope on wood, try 3',
      'Rope on wood, try 4',
    ])
    expect(arrived).toHaveBeenCalledTimes(10)
    expect(arrived.mock.calls[0]?.[1]).toMatchObject({
      id: 'row.0',
      row,
    })
  })

  it('goes on from a sound that was bent, and from the tries that are still being made', async () => {
    const { maker, look, arrived } = studioOf()
    look.mockResolvedValue({ ok: true, value: { status: 'running' } })
    await maker.ten(asked)
    const bent = { ...row, id: 'next', source: { ...source, semitones: -3, stretch: 1.4 } }
    await maker.ten({ ...asked, row: bent, from: { ...rope, name: 'Rope on wood, try 4' } })
    look.mockResolvedValue({ ok: true, value: { status: 'done' } })
    await vi.waitFor(() => expect(arrived).toHaveBeenCalledTimes(20))
    const next = arrived.mock.calls.map(([, sound]) => sound).filter((one) => one.row.id === 'next')
    expect(next[0]).toMatchObject({
      name: 'Rope on wood, try 11',
      semitones: -3,
      stretch: 1.4,
      row: bent,
    })
  })

  it('files each past the thirty, with its words, its model and its seed', async () => {
    const { maker, file, idle } = studioOf()
    await maker.ten(asked)
    await idle()
    expect(file.mock.calls[9]?.[0]).toEqual({
      moment: 'boat.docks',
      place: 39,
      name: 'Rope on wood, try 10',
      prompt: rope.prompt,
      model: 'stable-audio-3-small-sfx',
      seed: 10,
    })
  })
})

describe('the sound the same words begin from', () => {
  const startsAt = async (far: number | undefined) => {
    const { maker, queue, idle } = studioOf()
    await maker.ten({ ...asked, row: { ...row, ...(far === undefined ? {} : { far }) } })
    await idle()
    return new Set(queue.mock.calls.map(([order]) => order.start))
  }

  it('is the one in hand as it was made, and the slider says how far they go from it', async () => {
    const [near, ...others] = await startsAt(0.2)
    expect(others).toEqual([])
    expect(near).toEqual({ file: source.take, denoise: AnotherTry.placeOf(0.2).denoise })
  })

  it('is none at the end of the slider, nor in a row from before it had one', async () => {
    expect(await startsAt(1)).toEqual(new Set([null]))
    expect(await startsAt(undefined)).toEqual(new Set([null]))
  })

  it('is none for other words', async () => {
    const { maker, queue, idle } = studioOf()
    await maker.ten({ ...askedWords, row: { ...askedWords.row, far: 0.2 } })
    await idle()
    expect(queue.mock.calls[0]?.[0].start).toBeNull()
  })

  it('is the same one when a silent sound is made anew', async () => {
    const { maker, queue, fetched, idle } = studioOf()
    fetched.mockImplementation(async (job) => ({
      ok: true as const,
      value: job === 'job1' ? silence : struck,
    }))
    await maker.ten({ ...asked, row: { ...row, far: 0.5 } })
    await idle()
    expect(queue).toHaveBeenCalledTimes(11)
    expect(queue.mock.calls[10]?.[0].start).toEqual(queue.mock.calls[0]?.[0].start)
    expect(queue.mock.calls[10]?.[0].start?.file).toBe(source.take)
  })
})

describe('other words', () => {
  it('asks for ideas first, as far off as the slider stands', async () => {
    const { maker, ideas, queue, arrived, idle } = studioOf()
    const asking = maker.ten(askedWords)
    expect(maker.get().asking).toBe('words')
    await asking
    expect(maker.get().asking).toBeNull()
    await idle()
    expect(ideas).toHaveBeenCalledWith('boat.docks', rope, 0.9)
    expect(queue.mock.calls[3]?.[0].prompt).toBe('An oar, 3')
    expect(arrived.mock.calls[3]?.[1]).toMatchObject({ name: 'Oar 3', row: { way: 'words' } })
  })

  it('says why there are none, and queues nothing', async () => {
    const { maker, ideas, queue, say } = studioOf()
    ideas.mockResolvedValueOnce({ ok: false, why: 'Today’s words are used up' })
    await maker.ten(askedWords)
    expect(say).toHaveBeenCalledWith('Today’s words are used up')
    expect(queue).not.toHaveBeenCalled()
    expect(maker.get()).toEqual({ rows: [], asking: null })
  })
})

describe('a sound that is not good', () => {
  it('is made anew when it is silent, twice at most, and then counted as not made', async () => {
    const { maker, queue, fetched, arrived, say, idle } = studioOf()
    fetched.mockImplementation(async (job) => ({
      ok: true as const,
      value: ['job1', 'job11', 'job12'].includes(job) ? silence : struck,
    }))
    await maker.ten(asked)
    await idle()
    expect(queue).toHaveBeenCalledTimes(12)
    expect(arrived).toHaveBeenCalledTimes(9)
    expect(say).toHaveBeenCalledWith('One sound could not be made: it stayed silent')
  })

  it('leaves the others when its job failed, and says how many are missing', async () => {
    const { maker, look, arrived, say, idle } = studioOf()
    look.mockImplementation(async (job) => ({
      ok: true,
      value: ['job1', 'job2'].includes(job)
        ? { status: 'failed', lastError: 'no space left' }
        : { status: 'done' },
    }))
    await maker.ten(asked)
    await idle()
    expect(arrived).toHaveBeenCalledTimes(8)
    expect(say).toHaveBeenCalledWith('2 sounds could not be made: no space left')
  })
})

describe('a row under way', () => {
  const waiting = { status: 'queued' }

  it('says that every machine is busy, and counts what is still to come', async () => {
    const { maker, look } = studioOf()
    look.mockResolvedValue({ ok: true, value: waiting })
    await maker.ten(asked)
    await vi.waitFor(() => expect(maker.get().rows[0]?.waits).toBe('Waits for a free machine.'))
    expect(maker.get().rows[0]).toMatchObject({ ...asked.row, moment: 'boat.docks' })
    expect(maker.get().rows[0]?.wanted).toHaveLength(10)
    maker.leave()
  })

  it('says nothing of it while a machine is only just being found', async () => {
    const { maker, look, idle } = studioOf()
    const said = new Set<string | null | undefined>()
    maker.listen(() => said.add(maker.get().rows[0]?.waits))
    const looks = new Map<string, number>()
    look.mockImplementation(async (job) => {
      looks.set(job, (looks.get(job) ?? 0) + 1)
      return { ok: true, value: (looks.get(job) ?? 0) > 4 ? { status: 'done' } : waiting }
    })
    await maker.ten(asked)
    await idle()
    expect(said).toEqual(new Set([undefined, null]))
  })

  it('no longer says so once a machine is at it', async () => {
    const { maker, look } = studioOf()
    look.mockResolvedValue({ ok: true, value: waiting })
    await maker.ten(asked)
    await vi.waitFor(() => expect(maker.get().rows[0]?.waits).toBe('Waits for a free machine.'))
    look.mockResolvedValue({ ok: true, value: { status: 'running' } })
    await vi.waitFor(() => expect(maker.get().rows[0]?.waits).toBeNull())
    maker.leave()
  })

  it('goes on where it was when the game is opened again, asking for nothing twice', async () => {
    const first = studioOf()
    first.look.mockResolvedValue({ ok: true, value: waiting })
    await first.maker.ten(asked)
    first.maker.leave()

    const again = studioOf(first.keeps)
    await again.idle()
    expect(again.queue).not.toHaveBeenCalled()
    expect(again.arrived).toHaveBeenCalledTimes(10)
    expect(again.keeps.rows).toEqual([])
  })

  it('is given up with a press, and its jobs are called off', async () => {
    const { maker, look, cancel, arrived } = studioOf()
    look.mockResolvedValue({ ok: true, value: waiting })
    await maker.ten(asked)
    await maker.stop('row')
    expect(maker.get().rows).toEqual([])
    expect(cancel).toHaveBeenCalledTimes(10)
    expect(arrived).not.toHaveBeenCalled()
  })

  it('begins anew from nothing when what the browser kept is not a row', () => {
    expect(studioOf({ rows: 'gibberish' }).maker.get().rows).toEqual([])
  })
})
