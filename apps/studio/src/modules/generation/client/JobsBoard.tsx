// The board of Jobs (information-architecture.md, Jobs): what waits as thin lines, and under it a column for each machine
// that fills with what it ran in the last hour. The page reads it again on every beat, and time is the studio's own.
import type { CSSProperties } from 'react'
import { StateWord } from '../../../design/controls'
import { JobProgress } from '../../../shared/types/jobProgress'
import { BOARD_MS, type JobsBoardView } from '../../../shared/types/jobsBoard'
import type { WorkerView } from '../../../shared/types/worker'
import { type Block, type BoardColumn, busyWords, columnsOf, waitingWords } from './board'
import { failureLine } from './failureWords'
import { exitWords, whereforeWords } from './jobsView'
import { runTitleOf } from './jobTitle'

const TICKS = [0, 15, 30, 45, 60]
const MINUTE = 60_000

/** A part of the whole as CSS has it. */
const percent = (part: number): string => `${(part * 100).toFixed(3)}%`

const stateWords = { running: 'Running', done: 'Done', failed: 'Failed' } as const

/** How long a run took, in the fewest letters: a column is narrow on a phone. */
const tookShort = (took: number): string =>
  took < MINUTE ? `${Math.round(took / 1000)} s` : `${Math.round(took / MINUTE)} min`

/** What stands under a run's name: how far it is, what for, and how long it took. */
const detailsOf = ({ run, took }: Block): string =>
  [
    run.progress ? JobProgress.words(run.progress) : undefined,
    took === null ? undefined : tookShort(took),
    ...whereforeWords(run),
    exitWords(run),
    run.lastError ? failureLine(run.lastError) : undefined,
  ]
    .filter(Boolean)
    .join(' · ')

const RunBlock = ({ block }: { block: Block }) => {
  const { run, top, height, lane, lanes } = block
  const title = runTitleOf(run)
  const details = detailsOf(block)
  const place: CSSProperties = {
    top: percent(top),
    height: percent(height),
    left: percent(lane / lanes),
    width: percent(1 / lanes),
  }
  return (
    <li
      className="board-run"
      data-state={run.state}
      data-lent={run.lent ? '' : undefined}
      style={place}
      title={`${title}\n${stateWords[run.state]} · ${details}`}
    >
      <span className="board-run-title">{title}</span>
      <span className="visually-hidden">{stateWords[run.state]}</span>
      <span className="board-run-details tabular">{details}</span>
    </li>
  )
}

/** What the machine runs now, by name; how many when they are several. */
const NowWords = ({ column }: { column: BoardColumn }) => {
  const running = column.blocks.filter(({ run }) => run.state === 'running')
  const [only] = running
  if (only === undefined) return <span className="quiet">{column.rest}</span>
  return (
    <StateWord state="running">
      <span className="board-clip">
        {running.length === 1 ? runTitleOf(only.run) : `${running.length} runs`}
      </span>
    </StateWord>
  )
}

const Next = ({ next }: Pick<JobsBoardView, 'next'>) => (
  <div className="board-next">
    <span className="quiet type-label" id="board-next">
      Next
    </span>
    {next.length === 0 ? (
      <p className="quiet type-label board-none">
        Nothing waits. What is asked for starts at once.
      </p>
    ) : (
      <ol aria-labelledby="board-next">
        {next.map((run) => (
          <li key={run.id}>
            <span className="board-clip">{runTitleOf(run)}</span>
          </li>
        ))}
      </ol>
    )}
  </div>
)

type BoardProps = {
  readonly board: JobsBoardView
  readonly machines: ReadonlyArray<WorkerView>
}

/** How busy it is, in one sentence. */
export const BoardSummary = ({ board, machines }: BoardProps) => (
  <p className="board-summary">
    <strong>{busyWords(columnsOf(board, machines))}</strong>
    <span className="quiet"> · {waitingWords(board.waiting)}</span>
  </p>
)

export const JobsBoard = ({ board, machines }: BoardProps) => {
  const columns = columnsOf(board, machines)
  return (
    <div className="board" style={{ ['--machines' as string]: Math.max(1, columns.length) }}>
      <Next next={board.next} />
      {columns.length === 0 ? null : (
        // A region with a name takes focus, so a keyboard scrolls it when the machines outgrow the page.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        <section className="board-scroll" aria-label="The last hour by machine" tabIndex={0}>
          <div className="board-columns">
            <ol className="board-axis quiet tabular" aria-hidden="true">
              {TICKS.map((minutes) => (
                <li key={minutes} style={{ top: percent((minutes * MINUTE) / BOARD_MS) }}>
                  {minutes === 0 ? 'Now' : `${minutes} min`}
                </li>
              ))}
            </ol>
            {columns.map((column) => (
              <section key={column.id} className="board-column" aria-label={column.name}>
                <header className="board-head">
                  <h2 className="board-clip" title={column.name}>
                    {column.name}
                  </h2>
                  <NowWords column={column} />
                  <span className="quiet tabular">{column.busy}% busy</span>
                </header>
                <ol className="board-hour">
                  {column.blocks.map((block) => (
                    <RunBlock key={block.run.id} block={block} />
                  ))}
                </ol>
              </section>
            ))}
          </div>
        </section>
      )}
      <ul className="board-legend quiet type-label" aria-hidden="true">
        <li data-state="running">Running</li>
        <li data-state="done">Done</li>
        <li data-state="done" data-lent="">
          Lent to another machine
        </li>
        <li data-state="failed">Failed</li>
      </ul>
    </div>
  )
}
