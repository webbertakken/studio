import { ArrowRight, FastForward, PenLine, Repeat } from 'lucide-react'
import type { Moment } from '../../../../shared/audition/cueSheet'
import { SongPrompt } from '../../../../shared/audition/songPrompt'
import { FitMark, fitWordsOf } from '../casting/FitMark'
import { JudgeNotes } from '../casting/JudgeNotes'
import { Refuse } from '../casting/Refuse'
import { handsFree } from '../handsFree'
import { MusicWords } from './musicWords'
import type { SongFace } from './useSongFace'

/** What is said of the song in hand, or of the place while there is none (docs/specs/010-audition/audition.md, Music). */

type Props = {
  readonly face: SongFace
  readonly moment: Moment
  readonly isNarrow: boolean
}

/** Why the first stands first: what it meets best, and the one thing it meets least. */
const WhyFirst = ({ face }: Pick<Props, 'face'>) => {
  const { first } = face
  if (first?.song == null || first.said === null) return null
  const { best, worst } = first.said.heard
  return (
    <>
      <p className="cast-fit">
        <FitMark fit="best" />
        <span>
          <b>{first.song.title}</b> stands first: it fits the place best.
        </span>
      </p>
      <JudgeNotes said={{ best, worst, heard: null, change: null }} />
      <p className="cast-quiet">A judge’s order says what fits here, never what is good.</p>
    </>
  )
}

const AtRest = ({ face, moment }: Omit<Props, 'isNarrow'>) => (
  <section className="cast-notes" aria-label="The place">
    <p className="cast-when">{moment.when}</p>
    {face.desk.befores().map((before) => (
      <p key={before.place.id} className="song-from">
        <ArrowRight aria-hidden />
        <span>
          <b>{before.place.name}</b> {MusicWords.changeOf(before)}
        </span>
      </p>
    ))}
    <WhyFirst face={face} />
    <p className="cast-quiet">
      As loud as in the game: 10 dB under the narrator, and lower still while he speaks.
    </p>
  </section>
)

/** The ways to hear the song in hand that need no key of their own, and the words it was asked for with. */
const Tools = ({ face, moment, isNarrow }: Props) => {
  const { desk, song, state } = face
  if (song === null) return null
  const { playing } = state
  const isHeard = (way: string) => playing?.file === song.file && playing.way === way
  return (
    <p className="cast-tools">
      {isNarrow ? (
        <button
          type="button"
          className="cast-button"
          aria-pressed={isHeard('short')}
          {...handsFree}
          onClick={() => desk.hearSo(song.file, 'short')}
        >
          <FastForward aria-hidden /> All of it in 30 seconds
        </button>
      ) : null}
      {moment.music?.loop ? (
        <button
          type="button"
          className="cast-button"
          aria-pressed={isHeard('seam')}
          {...handsFree}
          onClick={() => desk.hearSo(song.file, 'seam')}
        >
          <Repeat aria-hidden /> Where the loop closes
        </button>
      ) : null}
      {desk.befores().map((before) =>
        before.song === null ? null : (
          <button
            key={before.place.id}
            type="button"
            className="cast-button"
            aria-pressed={isHeard('coming')}
            {...handsFree}
            onClick={() => desk.hearSo(song.file, 'coming', before)}
          >
            <ArrowRight aria-hidden /> Coming from {MusicWords.inASentence(before.place.name)}
          </button>
        ),
      )}
      <button type="button" className="cast-button" {...handsFree} onClick={face.openPanel.words}>
        <PenLine aria-hidden /> Its words <kbd aria-hidden>N</kbd>
      </button>
    </p>
  )
}

const TURN = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'] as const

/** "Third of eight. Fits the place, not the closest of these." */
const placeWords = (face: SongFace, file: string): string => {
  const turn = face.turnOf(file)
  const nth = turn === null ? undefined : TURN[turn.place - 1]
  return turn === null || nth === undefined ? '' : `${nth} of ${turn.of}. `
}

export const SongNotes = ({ face, moment, isNarrow }: Props) => {
  const { song } = face
  if (song === null) return <AtRest face={face} moment={moment} />
  const said = face.heardOf(song.file)
  return (
    <section className="cast-notes" aria-label="The song in hand">
      <header>
        <h3 title={song.title}>{song.title}</h3>
        <Tools face={face} moment={moment} isNarrow={isNarrow} />
      </header>
      {said?.fit == null ? null : (
        <p className="cast-fit">
          <FitMark fit={said.fit} />
          <span>
            {placeWords(face, song.file)}
            {fitWordsOf('music')[said.fit]}
          </span>
        </p>
      )}
      {said === null ? (
        <p className="cast-quiet cast-words">{SongPrompt.bare(song.prompt)}</p>
      ) : (
        <JudgeNotes said={said.heard} />
      )}
    </section>
  )
}

/** Turning the song in hand down stays in sight, however long what is said of it. */
export const RefuseSong = ({ face, isNarrow }: Omit<Props, 'moment'>) => {
  const { song, state, mayChoose } = face
  return song === null || !mayChoose ? null : (
    <Refuse
      refusal={face.casting.refusalOf(state.place, song.file)}
      hasKeys={!isNarrow}
      onRefuse={face.refuse}
      onForgive={face.forgive}
    />
  )
}
