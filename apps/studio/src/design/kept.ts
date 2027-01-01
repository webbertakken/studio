// Values that outlive the screen they are typed on (information-architecture.md, Make): a maker who changes mode or page
// finds their words as they left them. They live as long as the page, and never reach storage.
import { useSyncExternalStore } from 'react'

/** A place that holds one value, whoever shows it. */
export type KeptValue<Value> = {
  readonly read: () => Value
  readonly write: (value: Value) => void
  readonly subscribe: (listener: () => void) => () => void
}

/** A value kept for as long as somebody holds on to it. */
export const heldValue = <Value>(initial: Value): KeptValue<Value> => {
  const listeners = new Set<() => void>()
  let value = initial
  return {
    read: () => value,
    write: (next) => {
      value = next
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

const forgetters: Array<() => void> = []

/** A value kept for as long as the page, made once beside the screen it is typed on. */
export const keptValue = <Value>(initial: Value): KeptValue<Value> => {
  const kept = heldValue(initial)
  forgetters.push(() => kept.write(initial))
  return kept
}

/** Puts every kept value back as it began: when the member signs out, and between tests. */
export const forgetKeptValues = (): void => {
  for (const forget of forgetters) forget()
}

export const useKept = <Value>(kept: KeptValue<Value>): [Value, (value: Value) => void] => [
  useSyncExternalStore(kept.subscribe, kept.read, kept.read),
  kept.write,
]
