// Where each run stands on the board (information-architecture.md, Jobs): machines across, the last hour down, now at the
// top. A run is as tall as it took, so a full column is a busy machine.
import { instantOf } from '../../../client/time'
import { BOARD_MS, type BoardRun, type JobsBoardView } from '../../../shared/types/jobsBoard'
import type { WorkerView } from '../../../shared/types/worker'

type Machine = Pick<WorkerView, 'id' | 'machineName' | 'status' | 'paused' | 'currentJobId'>

/** A run in its column; top and height are parts of the hour, and runs that overlap stand side by side. */
export type Block = {
  readonly run: BoardRun
  readonly top: number
  readonly height: number
  readonly lane: number
  readonly lanes: number
  /** Milliseconds it took, or has run so far; null when its start is unknown. */
  readonly took: number | null
}

export type BoardColumn = {
  readonly id: string
  readonly name: string
  /** What the machine does while it runs nothing. */
  readonly rest: string
  readonly blocks: ReadonlyArray<Block>
  /** How much of the hour it was busy, in whole per cents. */
  readonly busy: number
}

const REMOVED = 'removed'

type Span = { readonly run: BoardRun; readonly from: number; readonly to: number }

const spanOf = (run: BoardRun, now: number): Span => {
  const to = run.endedAt === null ? now : Math.min(now, instantOf(run.endedAt).getTime())
  const from = run.startedAt === null ? to : Math.min(to, instantOf(run.startedAt).getTime())
  return { run, from, to }
}

/** Runs in groups of which each overlaps another, the newest group first. */
const groupsOf = (spans: ReadonlyArray<Span>): ReadonlyArray<ReadonlyArray<Span>> => {
  const groups: Span[][] = []
  let reach = Number.POSITIVE_INFINITY
  for (const span of spans.toSorted((a, b) => b.to - a.to || b.from - a.from)) {
    const group = groups.at(-1)
    if (group !== undefined && span.to > reach) group.push(span)
    else groups.push([span])
    reach = span.to > reach ? Math.min(reach, span.from) : span.from
  }
  return groups
}

const blocksOf = (group: ReadonlyArray<Span>, now: number): ReadonlyArray<Block> => {
  /** Down to when each lane is taken. */
  const taken: number[] = []
  const placed = group.map((span) => {
    const free = taken.findIndex((until) => span.to <= until)
    const lane = free === -1 ? taken.length : free
    taken[lane] = span.from
    return { span, lane }
  })
  const since = now - BOARD_MS
  return placed.map(({ span: { run, from, to }, lane }) => ({
    run,
    top: (now - to) / BOARD_MS,
    height: (to - Math.max(from, since)) / BOARD_MS,
    lane,
    lanes: taken.length,
    took: run.startedAt === null ? null : to - from,
  }))
}

/** How much of the hour is covered by runs, however many at once. */
const busyOf = (spans: ReadonlyArray<Span>, now: number): number => {
  const covered = groupsOf(spans).reduce((total, group) => {
    const from = Math.max(now - BOARD_MS, Math.min(...group.map((span) => span.from)))
    return total + Math.max(...group.map((span) => span.to)) - from
  }, 0)
  return Math.round((covered / BOARD_MS) * 100)
}

const restOf = (machine: Machine): string => {
  if (machine.status === 'offline') return 'Offline'
  if (machine.currentJobId) return 'Running'
  if (machine.paused) return 'Paused'
  return machine.status === 'disabled' ? 'Not sharing' : 'Ready'
}

/**
 * A column for each machine that is there or ran something this hour, by name, so that none moves while it is watched.
 * What a machine ran that is removed since stands in a last one.
 */
export const columnsOf = (
  { now: at, runs }: Pick<JobsBoardView, 'now' | 'runs'>,
  machines: ReadonlyArray<Machine>,
): ReadonlyArray<BoardColumn> => {
  const now = instantOf(at).getTime()
  const known = new Set(machines.map((machine) => machine.id))
  const ofMachine = Map.groupBy(runs, ({ machineId }) =>
    known.has(machineId) ? machineId : REMOVED,
  )
  const columnOf = (id: string, name: string, rest: string): BoardColumn => {
    const spans = (ofMachine.get(id) ?? []).map((run) => spanOf(run, now))
    return {
      id,
      name,
      rest,
      blocks: groupsOf(spans).flatMap((group) => blocksOf(group, now)),
      busy: busyOf(spans, now),
    }
  }
  const columns = machines
    .filter((machine) => machine.status !== 'offline' || ofMachine.has(machine.id))
    .toSorted((a, b) => a.machineName.localeCompare(b.machineName))
    .map((machine) => columnOf(machine.id, machine.machineName, restOf(machine)))
  return ofMachine.has(REMOVED)
    ? [...columns, columnOf(REMOVED, 'Removed machine', 'Gone')]
    : columns
}

/** "3 of 4 machines are busy", of those that are there. */
export const busyWords = (columns: ReadonlyArray<BoardColumn>): string => {
  const there = columns.filter(({ id, rest }) => id !== REMOVED && rest !== 'Offline')
  const busy = there.filter(({ blocks }) => blocks.some(({ run }) => run.state === 'running'))
  if (there.length === 0) return 'No machine is connected'
  if (there.length === 1) return busy.length === 1 ? 'The machine is busy' : 'The machine is free'
  return `${busy.length} of ${there.length} machines ${busy.length === 1 ? 'is' : 'are'} busy`
}

/** "5 runs wait". */
export const waitingWords = (waiting: number): string => {
  if (waiting === 0) return 'nothing waits'
  return waiting === 1
    ? '1 run waits'
    : `${new Intl.NumberFormat('en-GB').format(waiting)} runs wait`
}
