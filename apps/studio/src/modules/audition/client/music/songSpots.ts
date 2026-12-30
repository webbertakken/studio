import { z } from 'zod'
import { keptIn } from '../keptIn'

/**
 * Where each song was left (docs/specs/010-audition/audition.md, Music), so that it goes on from there whatever was
 * heard since. The browser remembers it, as the round and the other tabs take the page away.
 */

const spots = z.array(z.object({ file: z.string(), second: z.number().min(0) }))
/** The second a song was left at. */
export type Spot = z.infer<typeof spots>[number]

export type KeptSpots = {
  readonly read: () => readonly Spot[]
  readonly write: (spots: readonly Spot[]) => void
}

/** So many songs are remembered: those of all places of a game that a person goes back and forth between. */
const MOST = 60
/** A song that was left this close to its end was heard. */
const AT_END = 3

export const keptSpots = (game: string): KeptSpots => {
  const kept = keptIn(`audition.spots.${game}`)
  return { read: () => spots.safeParse(kept.read()).data ?? [], write: kept.write }
}

type Left = { readonly file: string; readonly seconds: number }

export const createSongSpots = (kept: KeptSpots) => {
  /** The song that was left last stands last. */
  let all = kept.read()

  const put = (next: readonly Spot[]) => {
    all = next.slice(-MOST)
    kept.write(all)
  }
  const without = (file: string) => all.filter((one) => one.file !== file)

  return {
    of: (file: string): number => all.find((one) => one.file === file)?.second ?? 0,
    leave: ({ file, seconds }: Left, second: number) =>
      put([...without(file), ...(second > seconds - AT_END ? [] : [{ file, second }])]),
    forget: (file: string) => put(without(file)),
    /** Of these songs the one that was left last. */
    lastOf: (files: readonly string[]): string | null =>
      all.findLast((one) => files.includes(one.file))?.file ?? null,
  } as const
}
