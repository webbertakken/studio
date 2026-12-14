// One volume for the whole studio (information-architecture.md, Audio player): every player plays at it, a change in
// one is heard in all, and it is kept for the next visit.

export type Volume = { readonly level: number; readonly muted: boolean }

/** Where the volume is kept: `localStorage` in the page. */
export type VolumeStorage = Pick<Storage, 'getItem' | 'setItem'>

/** The level before the maker sets one: loud enough to hear, below full. */
export const DEFAULT_VOLUME = 0.8

const LEVEL_KEY = 'studio.volume'
const MUTED_KEY = 'studio.muted'

const clamp = (level: number) => Math.min(1, Math.max(0, level))

const readKept = (storage: VolumeStorage | null, key: string): string | null => {
  try {
    return storage?.getItem(key) ?? null
  } catch {
    return null
  }
}

const keep = (storage: VolumeStorage | null, key: string, value: string) => {
  try {
    storage?.setItem(key, value)
  } catch {
    // Storage refused (a private window): the volume holds for this visit.
  }
}

export const createVolume = (storage: VolumeStorage | null) => {
  const kept = Number(readKept(storage, LEVEL_KEY) ?? Number.NaN)
  let current: Volume = {
    level: Number.isFinite(kept) ? clamp(kept) : DEFAULT_VOLUME,
    muted: readKept(storage, MUTED_KEY) === 'true',
  }
  const listeners = new Set<() => void>()
  const set = (next: Volume) => {
    current = next
    keep(storage, LEVEL_KEY, String(next.level))
    keep(storage, MUTED_KEY, String(next.muted))
    for (const listener of listeners) listener()
  }
  return {
    read: (): Volume => current,
    /** A level raised above silence also unmutes, as every player does. */
    setLevel: (level: number) =>
      set({ level: clamp(level), muted: current.muted && clamp(level) === 0 }),
    setMuted: (muted: boolean) => set({ ...current, muted }),
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export type VolumeStore = ReturnType<typeof createVolume>

/** The page's volume. */
export const studioVolume: VolumeStore = createVolume(
  typeof localStorage === 'undefined' ? null : localStorage,
)
