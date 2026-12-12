// Library (information-architecture.md, Library): the team's finished work as picture tiles, found
// by words and by kind; a tile shows only the picture, its words on hover, focus or touch; the
// selected item opens a side panel with its facts and Download. The room takes its light from it.
import { Link } from '@tanstack/react-router'
import { Download, Play, Square, X } from 'lucide-react'
import { useId, useState } from 'react'
import { ago } from '../../../client/time'
import { Pill } from '../../../design/controls'
import { useRoom } from '../../../design/useRoom'
import { projectName } from '../../../shared/projectNames'
import type { GlobalJobView, WorkerView } from '../../../shared/types/worker'
import { runTitleOf } from '../../generation/client/Jobs'
import { SendToReview } from '../../review/client/SendToReview'

export type LibraryKind = 'all' | 'image' | 'svg' | 'sound'

const kinds: ReadonlyArray<{ readonly id: LibraryKind; readonly label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Pictures' },
  { id: 'svg', label: 'Drawings' },
  { id: 'sound', label: 'Sounds' },
]

/** The library's items: finished runs with a file anybody may read. */
export const libraryItemsOf = (
  jobs: ReadonlyArray<GlobalJobView>,
  kind: LibraryKind,
  words: string,
): ReadonlyArray<GlobalJobView> => {
  const needle = words.trim().toLowerCase()
  return jobs.filter(
    (job) =>
      job.resultPath !== null &&
      (kind === 'all' || job.kind === kind || (kind === 'image' && job.kind === 'edit')) &&
      (needle === '' ||
        (job.prompt ?? '').toLowerCase().includes(needle) ||
        job.gameId.toLowerCase().includes(needle)),
  )
}

type LibraryProps = {
  readonly jobs: ReadonlyArray<GlobalJobView>
  readonly machines: ReadonlyArray<Pick<WorkerView, 'id' | 'machineName'>>
  readonly selected: string | undefined
  readonly now: Date
}

const Face = ({ job }: { job: GlobalJobView }) =>
  job.kind === 'sound' ? (
    <span className="tile-sound type-label">Sound</span>
  ) : (
    <img src={job.resultPath ?? ''} alt="" loading="lazy" />
  )

// A sound plays by a button: its words are its prompt, said beside it.
const SoundPlayer = ({ src, words }: { src: string; words: string }) => {
  const [playing, setPlaying] = useState<HTMLAudioElement | null>(null)
  const toggle = () => {
    if (playing) {
      playing.pause()
      setPlaying(null)
      return
    }
    const sound = new Audio(src)
    sound.addEventListener('ended', () => setPlaying(null))
    void sound.play().then(
      () => setPlaying(sound),
      () => setPlaying(null),
    )
  }
  return (
    <Pill variant="primary" icon={playing ? Square : Play} onClick={toggle}>
      {playing ? 'Stop' : 'Play'}
      <span className="visually-hidden"> {words}</span>
    </Pill>
  )
}

const Panel = ({
  job,
  machineName,
  now,
}: {
  job: GlobalJobView
  machineName: string | undefined
  now: Date
}) => (
  <aside className="library-panel surface" aria-labelledby="library-panel-title">
    <Link className="library-close" to="/library" search={{}} aria-label="Close">
      <X aria-hidden="true" className="inline-icon" />
    </Link>
    {job.kind === 'sound' ? (
      <SoundPlayer src={job.resultPath ?? ''} words={runTitleOf(job)} />
    ) : (
      <img className="library-panel-art" src={job.resultPath ?? ''} alt={job.prompt ?? ''} />
    )}
    <h2 className="type-title" id="library-panel-title">
      {runTitleOf(job)}
    </h2>
    <dl className="facts">
      <dt>Project</dt>
      <dd>{projectName(job.gameId)}</dd>
      {job.model ? (
        <>
          <dt>Model</dt>
          <dd>{job.model}</dd>
        </>
      ) : null}
      {machineName ? (
        <>
          <dt>Machine</dt>
          <dd>{machineName}</dd>
        </>
      ) : null}
      {job.completedAt ? (
        <>
          <dt>Made</dt>
          <dd>{ago(job.completedAt, now)}</dd>
        </>
      ) : null}
    </dl>
    <span className="row-actions">
      <SendToReview
        key={job.id}
        asset={`${job.gameId}/${job.kind || 'creatures'}/${job.id}`}
        title={runTitleOf(job)}
        model={job.model}
      />
      <a className="pill" data-variant="secondary" href={job.resultPath ?? ''} download>
        <Download className="pill-icon" aria-hidden="true" />
        <span>Download</span>
      </a>
    </span>
  </aside>
)

export const Library = ({ jobs, machines, selected, now }: LibraryProps) => {
  const [kind, setKind] = useState<LibraryKind>('all')
  const [words, setWords] = useState('')
  const searchId = useId()
  const items = libraryItemsOf(jobs, kind, words)
  const chosen = jobs.find((job) => job.id === selected && job.resultPath !== null)
  useRoom(chosen && chosen.kind !== 'sound' ? chosen.resultPath : null)
  const names = new Map(machines.map((machine) => [machine.id, machine.machineName]))
  return (
    <div className="library" data-open={chosen ? true : undefined}>
      <div className="library-main">
        <div className="toolbar">
          <label className="visually-hidden" htmlFor={searchId}>
            Search the library
          </label>
          <input
            id={searchId}
            className="field search-field"
            type="search"
            placeholder="Search by words or project"
            value={words}
            onChange={(event) => setWords(event.target.value)}
          />
          <div className="segmented" role="radiogroup" aria-label="Kind">
            {kinds.map((each) => (
              <label key={each.id} className="segment">
                <input
                  type="radio"
                  name="library-kind"
                  checked={kind === each.id}
                  onChange={() => setKind(each.id)}
                />
                <span>{each.label}</span>
              </label>
            ))}
          </div>
        </div>
        {items.length === 0 ? (
          <p className="empty-line">
            {jobs.some((job) => job.resultPath !== null)
              ? 'Nothing matches. Clear the search to see everything.'
              : 'Nothing made yet. What the team makes lands here.'}
          </p>
        ) : (
          <ul className="tiles" aria-label="Library">
            {items.map((job) => (
              <li key={job.id}>
                <Link
                  className="tile"
                  to="/library"
                  search={{ item: job.id }}
                  aria-current={job.id === selected ? 'true' : undefined}
                >
                  <Face job={job} />
                  <span className="tile-words">
                    <span>{runTitleOf(job)}</span>
                    <span className="quiet type-label">{projectName(job.gameId)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {chosen ? (
        <Panel
          job={chosen}
          machineName={chosen.claimedBy ? names.get(chosen.claimedBy) : undefined}
          now={now}
        />
      ) : null}
    </div>
  )
}
