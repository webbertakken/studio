/**
 * The private files a local run works on (generation-queue.md, Run inputs): the picture its maker put in, an edit's
 * mask, and the sound another one is varied from. Each lies under a name with a key of its own, and its worker's address carries that key, so knowing a
 * run's id tells neither. Only the worker is told the address.
 */
import { isPlainObject, Json } from '../../../../shared/kernel'

export type RunInput = 'picture' | 'mask' | 'sound'

/** Where an input is stored, and the URL its worker fetches it from while its job is in flight. */
export type PlacedRunInput = { readonly storageKey: string; readonly url: string }

const FILE = /^(?:picture|mask|sound)(-[0-9a-f]{32})?$/
const ADDRESS = /\/run-input\/([^/?#\s]+\/(?:picture|mask|sound)(?:-[0-9a-f]{32})?)$/
const ADDRESS_IN_TEXT = /[^\s"'()]*\/run-input\/[^\s"'()]*/g

const urlOf = (origin: string, address: string): string =>
  `${origin.replace(/\/+$/, '')}/api/v1/playground/run-input/${address}`

const storageKeyOf = (gameId: string, runId: string, file: string): string =>
  `${gameId}/run-inputs/${runId}-${file}`

/** A hearing's take in a stored task, as `TakeAddress` places it. */
const TAKE_ADDRESS = /\/generation\/run-input\/[^/?#\s]+\/[0-9a-f]{32}\/[^?#\s]+$/

/** `task` with each field `change` answers something else for: a new value, or undefined to leave the field out. */
const withFields = (task: string | null, change: (value: unknown) => unknown): string | null => {
  if (task === null) return null
  const parsed = Json.parse(task)
  if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null) return task
  if (Array.isArray(parsed.value)) return task
  const fields = Object.entries(parsed.value)
  const changed = fields.map(([name, value]) => [name, change(value)] as const)
  return changed.every(([, value], index) => value === fields[index]?.[1])
    ? task
    : JSON.stringify(Object.fromEntries(changed))
}

/** The same of the takes of a hearing, whose address each stands in its own `url`. */
const withTakes = (task: string | null, change: (address: string) => unknown): string | null =>
  withFields(task, (value) =>
    Array.isArray(value) && value.some((one) => isPlainObject(one) && isTakeAddress(one.url))
      ? value.map((one: unknown) =>
          isPlainObject(one) && isTakeAddress(one.url) ? { ...one, url: change(one.url) } : one,
        )
      : value,
  )

const isTakeAddress = (value: unknown): value is string =>
  typeof value === 'string' && TAKE_ADDRESS.test(value)

const addressIn = (value: unknown): string | null =>
  typeof value === 'string' ? (ADDRESS.exec(value)?.[1] ?? null) : null

export const RunInputs = {
  /** A place for a run's `input`, under a key nobody can work out. */
  place: (
    origin: string,
    run: { readonly gameId: string; readonly runId: string },
    input: RunInput,
  ): PlacedRunInput => {
    const file = `${input}-${crypto.randomUUID().replaceAll('-', '')}`
    return {
      storageKey: storageKeyOf(run.gameId, run.runId, file),
      url: urlOf(origin, `${run.runId}/${file}`),
    }
  },

  /**
   * The stored input a worker asks for as `file`, or null when `file` names none. One without a key belongs to a job
   * whose row keeps no maker, queued before inputs had keys; a job queued since is never served it.
   */
  storageKey: (
    job: { readonly gameId: string; readonly maker: string | null },
    runId: string,
    file: string,
  ): string | null => {
    const named = FILE.exec(file)
    if (named === null || (named[1] === undefined && job.maker !== null)) return null
    return storageKeyOf(job.gameId, runId, file)
  },

  /**
   * A stored task with each input's URL pointed at `origin`: a job queued again (a retry) fetches its inputs from the
   * studio as it is now, not from the origin it was first queued under. Other URLs, and a task that is not JSON, stay
   * as they are.
   */
  at: (task: string | null, origin: string): string | null =>
    withTakes(
      withFields(task, (value) => {
        const address = addressIn(value)
        return address === null ? value : urlOf(origin, address)
      }),
      (address) => `${origin.replace(/\/+$/, '')}${new URL(address).pathname}`,
    ),

  /** A stored task as people and apps read it: without its inputs' addresses. */
  leftOut: (task: string | null): string | null =>
    withTakes(
      withFields(task, (value) => (addressIn(value) === null ? value : undefined)),
      () => undefined,
    ),

  /** A worker's words without the address of an input it could not fetch. */
  unsaid: (words: string): string => words.replace(ADDRESS_IN_TEXT, 'its input'),
} as const
