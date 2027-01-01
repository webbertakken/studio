import {
  Dices,
  Download,
  FileMusic,
  ImagePlus,
  Mic,
  Music2,
  Pause,
  Play,
  SlidersHorizontal,
} from 'lucide-react'
import { useId, useState } from 'react'
// A song in Make: Music's list (information-architecture.md, Make: Music): its words, state and plan, Play and
// Download once it landed, and what can be made from it: a new seed, its settings again, a cover by its score.
import { inView } from '../../../client/inView'
import { ago } from '../../../client/time'
import { CopyPill, Pill, type RunState, StateWord } from '../../../design/controls'
import type { SongMeta } from '../../../shared/types/music'
import { failureWords } from '../../generation/client/failureWords'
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
      <CopyPill text={score} variant="quiet">
        Copy
      </CopyPill>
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
  name,
  playing,
  onPlay,
}: {
  song: Song
  name: string
  playing: boolean
  onPlay: (song: Song) => void
}) => (
  <Pill variant="secondary" icon={playing ? Pause : Play} onClick={() => onPlay(song)}>
    {playing ? 'Pause' : 'Play'} <span className="visually-hidden">{name}</span>
  </Pill>
)

/** A landed song's file, named by its id. */
const SongDownload = ({ song, name, path }: { song: Song; name: string; path: string }) => (
  <a
    className="pill"
    data-variant="quiet"
    href={path}
    download={`${song.id}.${song.assetKey?.split('.').at(-1) ?? 'mp3'}`}
    title="Download"
  >
    <Download className="pill-icon" aria-hidden="true" />
    <span className="visually-hidden">Download {name}</span>
  </a>
)

/** A song's name: its title, and its take when its request made several. */
export const songName = (song: Song): string =>
  song.take === null ? song.title : `${song.title} · take ${song.take}`

/** The cover drawn for a song, a quiet square while it is drawn or when there is none. */
export const SongCover = ({ song, size = 'row' }: { song: Song; size?: 'row' | 'bar' }) =>
  song.coverPath ? (
    <img className="song-cover-art" data-size={size} src={song.coverPath} alt="" loading="lazy" />
  ) : (
    <span
      className="song-cover-art song-cover-blank"
      data-size={size}
      data-waiting={song.coverWaiting || undefined}
      aria-hidden="true"
    >
      <Music2 />
    </span>
  )

const SongActions = ({
  song,
  name,
  details,
  detailsId,
  onDetails,
  onAgain,
  onReuse,
  onCover,
  onDraw,
}: {
  song: Song
  name: string
  details: boolean
  detailsId: string
  onDetails: () => void
  onAgain: (song: Song) => void
  onReuse: (song: Song) => void
  onCover: (song: Song) => void
  onDraw: (song: Song) => void
}) => {
  const settled = song.model !== null && song.status !== 'pending' && song.status !== 'processing'
  const score = song.plan?.score ?? song.settings?.score ?? null
  return (
    <>
      {settled ? (
        <>
          <Pill variant="quiet" icon={Dices} title="New seed" onClick={() => onAgain(song)}>
            <span className="visually-hidden">New seed for {name}</span>
          </Pill>
          <Pill
            variant="quiet"
            icon={SlidersHorizontal}
            title="Use its settings"
            onClick={() => onReuse(song)}
          >
            <span className="visually-hidden">Use the settings of {name}</span>
          </Pill>
        </>
      ) : null}
      {song.coverPath === null && !song.coverWaiting ? (
        <Pill
          variant="quiet"
          icon={ImagePlus}
          title="Draw its picture"
          onClick={() => onDraw(song)}
        >
          <span className="visually-hidden">Draw a picture for {name}</span>
        </Pill>
      ) : null}
      {song.model !== null && score ? (
        <Pill variant="quiet" icon={Mic} title="Make a cover" onClick={() => onCover(song)}>
          <span className="visually-hidden">Make a cover of {name}</span>
        </Pill>
      ) : null}
      <button
        type="button"
        className="pill"
        data-variant="quiet"
        title="Details"
        aria-expanded={details}
        aria-controls={detailsId}
        onClick={onDetails}
      >
        <FileMusic className="pill-icon" aria-hidden="true" />
        <span className="visually-hidden">Details of {name}</span>
      </button>
    </>
  )
}

/** What a song was asked with and what it was written as: its description, and its score when it has one. */
const SongDetails = ({ song, name, id }: { song: Song; name: string; id: string }) => {
  const score = song.plan?.score ?? song.settings?.score ?? null
  return (
    <div id={id} className="song-score-row song-details">
      <p className="song-description">{song.prompt}</p>
      {score ? <ScoreView score={score} name={name} /> : null}
    </div>
  )
}

export const SongRow = ({
  song,
  now,
  onAgain,
  onReuse,
  onCover,
  onDraw,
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
  /** Ask for a picture for a song that has none. */
  onDraw: (song: Song) => void
}) => {
  const [details, setDetails] = useState(false)
  const detailsId = useId()
  const path = songPathOf(song)
  const state = stateOf(song)
  const name = songName(song)
  const words = planWords(song.plan)
  return (
    <li
      className="take"
      data-current={playing === null ? undefined : 'true'}
      {...inView('Song', song.id)}
    >
      <SongCover song={song} />
      <div className="take-words">
        <p className="take-prompt song-title">{name}</p>
        <p className="quiet type-label">
          <StateWord state={state}>{STATE_WORDS[state]}</StateWord>
          {' · '}
          {ago(song.createdAt, now)}
          {song.status === 'failed' ? ` · ${failureWords(song.error)}` : null}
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
        {path ? (
          <SongPlay song={song} name={name} playing={playing === true} onPlay={onPlay} />
        ) : null}
        {path ? <SongDownload song={song} name={name} path={path} /> : null}
        <SongActions
          song={song}
          name={name}
          details={details}
          detailsId={detailsId}
          onDetails={() => setDetails((open) => !open)}
          onAgain={onAgain}
          onReuse={onReuse}
          onCover={onCover}
          onDraw={onDraw}
        />
      </span>
      {details ? <SongDetails song={song} name={name} id={detailsId} /> : null}
    </li>
  )
}
