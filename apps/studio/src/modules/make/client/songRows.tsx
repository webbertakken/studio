// A song in Make: Music's list (information-architecture.md, Make: Music): its words, state and plan, Play and
// Download once it landed, and what can be made from it: a new seed, its settings again, a cover by its score.
import { Dices, Download, FileMusic, Mic, Pause, Play, SlidersHorizontal } from 'lucide-react'
import { useId, useState } from 'react'
import { ago } from '../../../client/time'
import { Pill, type RunState, StateWord } from '../../../design/controls'
import type { SongMeta } from '../../../shared/types/music'
import { type Song, songPathOf } from './audioApi'
import { lengthWords } from './songDraft'

/** A worker song waits for a machine before it is made; a Suno song is made from the start. */
const stateOf = (song: Song): RunState =>
  song.status === 'done'
    ? 'done'
    : song.status === 'failed'
      ? 'failed'
      : song.model !== null && song.status === 'pending'
        ? 'waiting'
        : 'running'

const STATE_WORDS: Readonly<Record<RunState, string>> = {
  done: 'Ready',
  failed: 'Failed',
  running: 'Making',
  waiting: 'Waiting for a machine',
}

const languageNames = new Intl.DisplayNames(['en-GB'], { type: 'language' })

/** `3/4`; six beats read as `6/8`. */
export const metreWords = (beats: string): string => (beats === '6' ? '6/8' : `${beats}/4`)

/** What the model planned, as short labels: tempo, key, metre, length, language. */
export const planWords = (meta: SongMeta | null): string[] => {
  const plan = meta?.plan
  if (!meta || !plan) return []
  const language =
    plan.language && plan.language !== 'unknown'
      ? (languageNames.of(plan.language) ?? plan.language)
      : null
  return [
    plan.bpm === undefined ? null : `${Math.round(plan.bpm)} BPM`,
    plan.keyscale ?? null,
    plan.timesignature === undefined ? null : metreWords(plan.timesignature),
    meta.seconds === null ? null : lengthWords(meta.seconds),
    language,
  ].filter((word): word is string => word !== null)
}

const ScoreView = ({ score, name }: { score: string; name: string }) => (
  <div className="song-score">
    <pre aria-label={`Score of ${name}`}>{score}</pre>
    <span className="row-actions">
      <Pill variant="quiet" onClick={() => void navigator.clipboard.writeText(score)}>
        Copy
      </Pill>
      <a
        className="pill"
        data-variant="quiet"
        download="score.abc"
        href={`data:text/vnd.abc;charset=utf-8,${encodeURIComponent(score)}`}
      >
        Download .abc
      </a>
    </span>
  </div>
)

/** Play or Pause of a landed song, in the player at the bottom. */
const SongPlay = ({
  song,
  playing,
  onPlay,
}: {
  song: Song
  playing: boolean
  onPlay: (song: Song) => void
}) => (
  <Pill variant="secondary" icon={playing ? Pause : Play} onClick={() => onPlay(song)}>
    {playing ? 'Pause' : 'Play'} <span className="visually-hidden">{song.prompt}</span>
  </Pill>
)

/** A landed song's file, named by its id. */
const SongDownload = ({ song, path }: { song: Song; path: string }) => (
  <a
    className="pill"
    data-variant="quiet"
    href={path}
    download={`${song.id}.${song.assetKey?.split('.').at(-1) ?? 'mp3'}`}
    title="Download"
  >
    <Download className="pill-icon" aria-hidden="true" />
    <span className="visually-hidden">Download {song.prompt}</span>
  </a>
)

export const SongRow = ({
  song,
  now,
  onAgain,
  onReuse,
  onCover,
  playing,
  onPlay,
}: {
  song: Song
  now: Date
  /** Whether this song is in the player at the bottom: null when it is not, else whether it sounds. */
  playing: boolean | null
  /** Hand this song to the player at the bottom, or pause or resume it there. */
  onPlay: (song: Song) => void
  onAgain: (song: Song) => void
  onReuse: (song: Song) => void
  onCover: (song: Song) => void
}) => {
  const [scoreOpen, setScoreOpen] = useState(false)
  const scoreId = useId()
  const path = songPathOf(song)
  const state = stateOf(song)
  const score = song.plan?.score ?? song.settings?.score ?? null
  const worker = song.model !== null
  const words = planWords(song.plan)
  return (
    <li className="take song" data-current={playing === null ? undefined : 'true'}>
      <div className="take-words">
        <p className="take-prompt">{song.prompt}</p>
        <p className="quiet type-label">
          <StateWord state={state}>{STATE_WORDS[state]}</StateWord>
          {' · '}
          {ago(song.createdAt, now)}
          {song.status === 'failed' && song.error ? ` · ${song.error}` : null}
        </p>
        {words.length > 0 || song.seed !== null ? (
          <ul className="song-plan type-label" aria-label="Plan">
            {words.map((word) => (
              <li key={word}>{word}</li>
            ))}
            {song.seed !== null ? <li>seed {song.seed}</li> : null}
          </ul>
        ) : null}
      </div>
      <span className="row-actions">
        {path ? <SongPlay song={song} playing={playing === true} onPlay={onPlay} /> : null}
        {path ? <SongDownload song={song} path={path} /> : null}
        {worker && song.status !== 'pending' && song.status !== 'processing' ? (
          <>
            <Pill variant="quiet" icon={Dices} title="New seed" onClick={() => onAgain(song)}>
              <span className="visually-hidden">New seed for {song.prompt}</span>
            </Pill>
            <Pill
              variant="quiet"
              icon={SlidersHorizontal}
              title="Use its settings"
              onClick={() => onReuse(song)}
            >
              <span className="visually-hidden">Use the settings of {song.prompt}</span>
            </Pill>
          </>
        ) : null}
        {worker && score ? (
          <>
            <Pill variant="quiet" icon={Mic} title="Make a cover" onClick={() => onCover(song)}>
              <span className="visually-hidden">Make a cover of {song.prompt}</span>
            </Pill>
            <button
              type="button"
              className="pill"
              data-variant="quiet"
              title="Score"
              aria-expanded={scoreOpen}
              aria-controls={scoreId}
              onClick={() => setScoreOpen((open) => !open)}
            >
              <FileMusic className="pill-icon" aria-hidden="true" />
              <span className="visually-hidden">Score of {song.prompt}</span>
            </button>
          </>
        ) : null}
      </span>
      {scoreOpen && score ? (
        <div id={scoreId} className="song-score-row">
          <ScoreView score={score} name={song.prompt} />
        </div>
      ) : null}
    </li>
  )
}
