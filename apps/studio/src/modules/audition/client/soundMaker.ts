import { z } from 'zod'
import { AnotherTry } from '../../../shared/audition/anotherTry'
import type { NewTake, SoundIdea, Take } from '../../../shared/audition/auditionApi'
import type { Moment, MomentSound } from '../../../shared/audition/cueSheet'
import { TEN } from '../../../shared/audition/otherWords'
import {
  type MadeSound,
  type SoundRow,
  soundRow,
  THIRTY,
  type Way,
} from '../../../shared/audition/soundChoice'
import { SoundNames } from '../../../shared/audition/soundNames'
import { type ReadyTake, Take as Takes } from '../../../shared/audition/take'

/**
 * Ten more of a sound, made on a machine (docs/specs/010-audition/audition.md, Sounds): the same words again, or other
 * words. The studio's queue does the work, so a row that is under way outlives the page: it is kept in the browser with
 * its jobs, and goes on when the game is opened again.
 */

/** The model every sound of Audition is made with. */
export const SOUND_MODEL = 'stable-audio-3-small-sfx'

/** How long a sound takes from its turn to the page, in seconds, as measured in the studio's queue. */
const SECONDS_A_SOUND = 6
/** A silent, static or cut sound is made anew, so many times in all. */
const TRIES = 3
const LOOK_MS = 1500
/** While no machine is at it, there is less to look at. */
const IDLE_LOOK_MS = 10_000
/** A sound that is still queued after so many looks waits because every machine is busy or away. */
const LOOKS_QUEUED = 4
/** A sound of which nothing is said. */
const UNSAID = { seconds: 1, loop: false }
/** So many looks without an answer, and the row waits for the page to be opened again. */
const LOOKS_LOST = 20

const wanted = z.object({
  place: z.number(),
  name: z.string(),
  prompt: z.string(),
  seed: z.number(),
  job: z.string(),
  tries: z.number(),
})
type Wanted = z.infer<typeof wanted>

const makingRow = z.object({
  ...soundRow.shape,
  way: z.enum(['again', 'words']),
  moment: z.string(),
  wanted: z.array(wanted),
})
/** A row that is being made: the sounds that are still to come, in the order they are looked for. */
export type MakingRow = z.infer<typeof makingRow> & {
  /** What it waits for, in words; null while a machine is at it, or is only just being found. */
  readonly waits: string | null
}
export const makingRows = z.array(makingRow)

export type Answer<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly why: string }

/** A job as the queue answers it. */
export type SoundJob = {
  readonly status: string
  readonly lastError?: string | null | undefined
}

/** The sound that others are varied from: a take as it was made, and how much of it is made anew. */
export type SoundStart = { readonly file: string; readonly denoise: number }

export type SoundOrder = Pick<MomentSound, 'seconds' | 'loop'> & {
  readonly prompt: string
  readonly seed: number
  /** null for a sound that is made from its words alone. */
  readonly start: SoundStart | null
}

export type MakerWorld = {
  readonly ideas: (
    moment: string,
    from: SoundIdea,
    far: number,
  ) => Promise<Answer<readonly SoundIdea[]>>
  readonly queue: (order: SoundOrder) => Promise<Answer<string>>
  readonly look: (job: string) => Promise<Answer<SoundJob>>
  readonly fetch: (job: string) => Promise<Answer<Uint8Array>>
  readonly cancel: (job: string) => Promise<unknown>
  /** Files a finished sound with its game, and answers its file. */
  readonly file: (take: NewTake, wav: Uint8Array<ArrayBuffer>) => Promise<Answer<string>>
  readonly wait: (milliseconds: number) => Promise<void>
  readonly seed: () => number
  /** The rows under way, as this browser keeps them. */
  readonly kept: { readonly read: () => unknown; readonly write: (rows: unknown) => void }
  readonly momentOf: (id: string) => Moment | undefined
  readonly arrived: (moment: string, sound: MadeSound, take: Take) => void
  readonly say: (words: string) => void
}

export type SoundMaker = ReturnType<typeof createSoundMaker>

export type MakerState = {
  readonly rows: readonly MakingRow[]
  /** The way that was just asked for, until its row stands. */
  readonly asking: Exclude<Way, 'bend'> | null
}

type Asked = {
  readonly moment: string
  readonly row: SoundRow & { readonly way: Exclude<Way, 'bend'> }
  /** The take the ten are made from: its name and its words. */
  readonly from: SoundIdea
  /** The words are the person's own: ten tries are made of them, and none are thought up. */
  readonly areWritten?: boolean
  /** The names of the sounds the moment has already, so that the tries go on from there. */
  readonly names: readonly string[]
}

/** What a sound says of the row it stands in. */
const standsIn = ({
  moment: _moment,
  wanted: _wanted,
  waits: _waits,
  ...row
}: MakingRow): SoundRow => row

const startOf = ({ way, far, source }: SoundRow): SoundStart | null => {
  if (way !== 'again' || far === undefined || source === undefined) return null
  const { denoise } = AnotherTry.placeOf(far)
  return denoise === null ? null : { file: source.take, denoise }
}

const many = (count: number): string => (count === 1 ? 'One sound' : `${count} sounds`)

export const createSoundMaker = (world: MakerWorld) => {
  let state: MakerState = { rows: [], asking: null }
  let isOpen = false
  const working = new Set<string>()
  const listeners = new Set<() => void>()

  const set = (next: Partial<MakerState>) => {
    state = { ...state, ...next }
    for (const told of listeners) told()
  }
  const setRows = (rows: readonly MakingRow[]) => {
    world.kept.write(makingRows.parse(rows))
    set({ rows })
  }
  const rowOf = (id: string) => state.rows.find((one) => one.id === id)
  const change = (id: string, to: Partial<MakingRow>) =>
    setRows(state.rows.map((one) => (one.id === id ? { ...one, ...to } : one)))

  const order = async (
    { sound }: Moment,
    idea: SoundIdea & { readonly place: number },
    { tries, start }: Pick<Wanted, 'tries'> & Pick<SoundOrder, 'start'>,
  ): Promise<Answer<Wanted>> => {
    const seed = world.seed()
    const { seconds, loop } = sound ?? UNSAID
    const queued = await world.queue({ prompt: idea.prompt, seconds, loop, seed, start })
    return queued.ok ? { ok: true, value: { ...idea, seed, tries, job: queued.value } } : queued
  }

  /** The first sound of the row that is done, or what stopped it; null when the page went meanwhile. */
  const done = async (id: string, { job }: Wanted): Promise<Answer<Uint8Array> | null> => {
    let queued = 0
    for (let lost = 0; lost < LOOKS_LOST;) {
      const looked = await world.look(job)
      if (!isOpen || rowOf(id) === undefined) return null
      if (!looked.ok) {
        lost += 1
        await world.wait(IDLE_LOOK_MS)
        continue
      }
      lost = 0
      const { status, lastError } = looked.value
      if (status === 'done') return world.fetch(job)
      if (status !== 'queued' && status !== 'claimed' && status !== 'running')
        return { ok: false, why: lastError ?? 'the machine gave no reason' }
      queued = status === 'queued' ? queued + 1 : 0
      const waits = queued > LOOKS_QUEUED ? 'Waits for a free machine.' : null
      if (rowOf(id)?.waits !== waits) change(id, { waits })
      await world.wait(waits === null ? LOOK_MS : IDLE_LOOK_MS)
    }
    return null
  }

  const keep = async (
    row: MakingRow,
    { place, name, prompt, seed }: Wanted,
    { wav }: ReadyTake,
  ): Promise<string | null> => {
    const take = { place: THIRTY + place, name, prompt, model: SOUND_MODEL, seed }
    const filed = await world.file({ moment: row.moment, ...take }, wav)
    if (!filed.ok) return filed.why
    world.arrived(
      row.moment,
      {
        id: `${row.id}.${place}`,
        take: filed.value,
        name,
        // It goes on from the sound it was made from, and so is bent as that one was.
        semitones: row.source?.semitones ?? 0,
        stretch: row.source?.stretch ?? 1,
        row: standsIn(row),
      },
      { ...take, file: filed.value },
    )
    return null
  }

  /** What becomes of a sound that came: it is made anew, or it is kept; and why neither, when it is lost. */
  const judge = async (
    row: MakingRow,
    next: Wanted,
    { moment, made }: { readonly moment: Moment; readonly made: Answer<Uint8Array> },
  ): Promise<{ readonly again: Wanted } | { readonly lost: string | null }> => {
    if (!made.ok) return { lost: made.why }
    const ready = Takes.ready(made.value, moment.sound ?? UNSAID)
    if (ready === null) return { lost: 'what came is no sound' }
    if (ready.faults.length > 0 && next.tries < TRIES) {
      const again = await order(moment, next, { tries: next.tries + 1, start: startOf(row) })
      if (again.ok) return { again: again.value }
    }
    return {
      lost: ready.faults.includes('silent') ? 'it stayed silent' : await keep(row, next, ready),
    }
  }

  /** The row, the sound it looks for next and their moment; null when nothing is left of it. */
  const nextOf = (id: string) => {
    const row = rowOf(id)
    const next = row?.wanted[0]
    const moment = row === undefined ? undefined : world.momentOf(row.moment)
    return row === undefined || next === undefined || moment === undefined
      ? null
      : { row, next, moment }
  }

  /** Looks for the sounds of a row one after the other, as the queue makes them in that order. */
  const workOff = async (id: string): Promise<void> => {
    const failures: string[] = []
    for (let at = nextOf(id); at !== null; at = nextOf(id)) {
      const made = await done(id, at.next)
      if (made === null) return
      const judged = await judge(at.row, at.next, { moment: at.moment, made })
      const rest = at.row.wanted.slice(1)
      if ('again' in judged) change(id, { wanted: [...rest, judged.again] })
      else {
        if (judged.lost !== null) failures.push(judged.lost)
        change(id, { wanted: rest })
      }
    }
    setRows(state.rows.filter((one) => one.id !== id))
    if (failures.length > 0) world.say(`${many(failures.length)} could not be made: ${failures[0]}`)
  }

  const work = async (id: string): Promise<void> => {
    if (working.has(id)) return
    working.add(id)
    await workOff(id)
    working.delete(id)
  }

  return {
    listen: (told: () => void) => {
      listeners.add(told)
      return () => {
        listeners.delete(told)
      }
    },
    get: () => state,
    /** Goes on with what was under way when the page was last open. */
    open: () => {
      isOpen = true
      const kept = makingRows.safeParse(world.kept.read())
      if (state.rows.length === 0 && kept.success && kept.data.length > 0)
        set({ rows: kept.data.map((row) => ({ ...row, waits: null })) })
      for (const { id } of state.rows) void work(id)
    },
    /** Looks no further; the queue makes what was asked. */
    leave: () => {
      isOpen = false
    },
    ten: async ({
      moment: id,
      row: begun,
      from,
      names,
      areWritten = false,
    }: Asked): Promise<void> => {
      const moment = world.momentOf(id)
      if (moment === undefined || state.asking !== null) return
      set({ asking: begun.way })
      const tried = SoundNames.lastTry(from.name, [
        ...names,
        ...state.rows
          .filter((one) => one.moment === id)
          .flatMap((one) => one.wanted.map(({ name }) => name)),
      ])
      const ideas: Answer<readonly SoundIdea[]> =
        begun.way === 'words' && !areWritten
          ? await world.ideas(id, from, begun.far ?? 0)
          : {
              ok: true,
              value: Array.from({ length: TEN }, (_, index) => ({
                name: SoundNames.nthTry(from.name, tried + index + 1),
                prompt: from.prompt,
              })),
            }
      const start = startOf(begun)
      const orders = ideas.ok
        ? await Promise.all(
            ideas.value.map((idea, place) =>
              order(moment, { ...idea, place }, { tries: 1, start }),
            ),
          )
        : []
      set({ asking: null })
      const queued = orders.flatMap((one) => (one.ok ? [one.value] : []))
      const refusal = ideas.ok ? orders.find((one) => !one.ok) : ideas
      if (refusal !== undefined && !refusal.ok) world.say(refusal.why)
      if (queued.length === 0) return
      const row: MakingRow = { ...begun, moment: id, wanted: queued, waits: null }
      setRows([...state.rows, row])
      void work(row.id)
    },
    /** Gives a row up: what is not made yet is called off. */
    stop: async (id: string): Promise<void> => {
      const row = rowOf(id)
      if (row === undefined) return
      setRows(state.rows.filter((one) => one.id !== id))
      await Promise.all(row.wanted.map(({ job }) => world.cancel(job)))
    },
  }
}

/** In how many seconds the sound at `index` of a row that is being made may be there. */
export const secondsUntil = (index: number): number => (index + 1) * SECONDS_A_SOUND
