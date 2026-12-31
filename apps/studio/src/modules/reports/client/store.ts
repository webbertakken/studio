import { useSyncExternalStore } from 'react'

/** One value that several parts of the page read, some of them outside its router. */
export const createStore = <Value>(first: Value) => {
  let value = first
  const listeners = new Set<() => void>()
  const store = {
    get: () => value,
    set: (next: Value) => {
      if (Object.is(next, value)) return
      value = next
      for (const listener of listeners) listener()
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
  return { ...store, use: () => useSyncExternalStore(store.subscribe, store.get) }
}
