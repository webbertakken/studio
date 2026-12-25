import { Codec, isPlainObject } from '../kernel'

/** The optional inputs of each task kind a worker reads, by their wire names. */
export type TaskInputs = Readonly<Record<string, readonly string[]>>

const names = Codec.array(Codec.string)

export const TaskInputs = {
  /** The inputs as declared, or nothing when they are not lists of names per kind. */
  parse: (value: unknown): TaskInputs | undefined => {
    if (!isPlainObject(value)) return undefined
    const lists = Object.entries(value).map(([kind, list]) => [kind, names(list)] as const)
    return lists.every(([, list]) => list.ok)
      ? Object.fromEntries(lists.map(([kind, list]) => [kind, list.ok ? list.value : []]))
      : undefined
  },
} as const
