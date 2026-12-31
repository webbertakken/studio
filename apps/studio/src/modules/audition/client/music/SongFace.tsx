import { ListMusic, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Moment } from '../../../../shared/audition/cueSheet'
import { SongPrompt } from '../../../../shared/audition/songPrompt'
import { CastingFace } from '../casting/CastingFace'
import { CastingWords } from '../casting/castingWords'
import { GameWish } from '../casting/GameWish'
import { LeftOut } from '../casting/leftOut'
import { LeftOutPanel } from '../casting/LeftOutPanel'
import { Steer } from '../casting/Steer'
import { WordsPanel } from '../casting/WordsPanel'
import { handsFree } from '../handsFree'
import { SongPool } from './MusicBar'
import { MusicWords } from './musicWords'
import { NewSongs } from './NewSongs'
import { SongHow } from './SongHow'
import { RefuseSong, SongNotes } from './SongNotes'
import { SongRows } from './SongRows'
import type { SongFace as Face } from './useSongFace'

/**
 * A place with music (docs/specs/010-audition/audition.md, Music): the round it is heard in and beside it one page of
 * notes, where whatever is read stands; under both the songs as rows. Only the places of the parts are decided here.
 */

type Props = {
  readonly face: Face
  readonly moment: Moment
  readonly film: ReactNode
  /** Whether a filmed round of this place plays over its songs. */
  readonly isInRound: boolean
  readonly isNarrow: boolean
}

/** What is open in the place of the notes; null when nothing is. */
const Opened = ({ face }: Pick<Props, 'face'>) => {
  const { opened, state, desk, asking, mayChoose, openPanel } = face
  if (opened === null) return null
  const askGame = async (words: string, isAnew: boolean) => {
    if (!(await face.askGame(words, isAnew))) return
    openPanel.close()
    face.setDraft('')
  }
  if (opened.panel === 'words') {
    const source = face.source()
    return source === null || state.hand === null ? null : (
      <WordsPanel
        key={state.hand}
        subject="music"
        take={source}
        bare={SongPrompt.bare}
        makes={{
          what: 'New songs from the new words',
          takes: CastingWords.costOf('music', 1, face.hasJudge).takes,
        }}
        mayChoose={mayChoose}
        isAsking={asking !== null}
        onChange={face.changeWords}
        onMake={(prompt) => {
          face.songsOfWords(prompt)
          openPanel.close()
        }}
        onClose={openPanel.close}
      />
    )
  }
  if (opened.panel === 'left')
    return (
      <LeftOutPanel
        passes={face.whole === null ? null : LeftOut.passesOf(face.whole)}
        listed={face.whole?.shortlist.length ?? 0}
        isMissing={face.isMissing}
        hand={state.hand}
        back={face.back}
        mayChoose={mayChoose}
        isAsking={asking !== null}
        onHear={face.hearLeft}
        onRescue={face.rescue}
        onAgain={() => void openPanel.lookWhole()}
        onClose={openPanel.close}
      />
    )
  return 'words' in opened ? (
    <GameWish
      subject="music"
      words={opened.words}
      open={face.open.length}
      hasJudge={face.hasJudge}
      settled={desk.places.length - face.open.length}
      asking={asking}
      onAsk={(isAnew) => void askGame(opened.words, isAnew)}
      onClose={openPanel.close}
    />
  ) : null
}

/** Where the casting of the place stands. Beside a song in hand only what still changes, or has nothing to hear. */
const Casting = ({ face, moment, isNarrow }: Pick<Props, 'face' | 'moment' | 'isNarrow'>) => {
  const { line, desk, song } = face
  const isRead =
    line !== null && CastingWords.isOver(line) && line.shortlist.length > 0 && song !== null
  // On a phone it stands above the rows: one that left as a song is pressed would move the next one away.
  if (isRead && !isNarrow) return null
  return (
    <CastingFace
      subject="music"
      line={line}
      before={desk.songsAt().length}
      lacks={moment.waits}
      hasJudge={face.hasJudge}
      mayChoose={face.mayChoose}
      asking={face.asking}
      isCut={face.isCut}
      onCast={face.cast}
      onStop={face.stop}
      onLeftOut={face.openPanel.left}
      isBrief={song !== null && !isNarrow}
    />
  )
}

/** The new order of a judge that waits for a press, or the way to where the songs came from. */
const From = ({ face }: Pick<Props, 'face'>) => {
  const { line, waiting, opened } = face
  if (waiting !== null)
    return (
      <button type="button" className="cast-link face-from" {...handsFree} onClick={face.showOrder}>
        <Sparkles aria-hidden />{' '}
        <span>
          {waiting === 0 ? 'A new order' : CastingWords.count(waiting, 'new song')}
          <i>, show {waiting < 2 ? 'it' : 'them'}</i>
        </span>
      </button>
    )
  if (line === null || line.made === 0) return null
  return (
    <button
      type="button"
      className="cast-link face-from"
      aria-expanded={opened?.panel === 'left'}
      {...handsFree}
      onClick={face.openPanel.left}
    >
      <ListMusic aria-hidden />{' '}
      <span>
        {line.made} made
        <i>, {line.shortlist.length} shown</i>
      </span>
      <kbd aria-hidden>M</kbd>
    </button>
  )
}

export const SongFace = ({ face, moment, film, isInRound, isNarrow }: Props) => {
  const { desk, opened } = face
  const casting = <Casting face={face} moment={moment} isNarrow={isNarrow} />
  return (
    <section className="song-face" aria-label={moment.name}>
      <output className="visually-hidden">
        {moment.name}: {CastingWords.newsOf('music', face.line, desk.songsAt().length)}
      </output>
      <header className="row-head">
        <h2>{moment.name}</h2>
        <p>{MusicWords.metaOf(moment)}</p>
        {desk.choiceAt(moment.id).settled ? <span className="row-done">Settled</span> : null}
        <From face={face} />
      </header>
      <div className="song-film">
        {film}
        {isInRound ? (
          <SongHow desk={desk} />
        ) : (
          <p className="song-under">
            No round of this place was filmed yet, so its songs are heard alone, as loud as in the
            game.
          </p>
        )}
      </div>
      {isNarrow && opened === null ? <div className="face-casting">{casting}</div> : null}
      <div className="song-side" data-open={opened !== null || undefined}>
        {opened === null ? (
          <>
            {/* A region with a name takes focus, so that a keyboard scrolls notes longer than their place. */}
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
            <section className="song-said" aria-label="What is said of the song" tabIndex={0}>
              <SongNotes face={face} moment={moment} isNarrow={isNarrow} />
            </section>
            <RefuseSong face={face} isNarrow={isNarrow} />
            {isNarrow ? null : casting}
          </>
        ) : (
          <Opened face={face} />
        )}
        {isNarrow ? null : <Steer subject="music" face={face} />}
      </div>
      <div className="song-rows">
        <SongRows face={face} loops={moment.music?.loop ?? false} />
        {isNarrow ? <NewSongs face={face} /> : null}
      </div>
      {isNarrow ? (
        <div className="face-pool">
          <SongPool
            desk={desk}
            wish={moment.music?.songs ?? 1}
            mayChoose={face.mayChoose}
            onKeep={face.keep}
          />
        </div>
      ) : null}
    </section>
  )
}
