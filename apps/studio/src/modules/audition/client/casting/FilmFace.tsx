import { ChevronDown, ListMusic } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Moment } from '../../../../shared/audition/cueSheet'
import { SoundPrompt } from '../../../../shared/audition/soundPrompt'
import { handsFree } from '../handsFree'
import { MomentWords } from '../momentWords'
import { Asking, MoreSounds } from '../MoreSounds'
import { Pads, type PadsProps } from '../Pads'
import { Pool, Slides } from '../SoundBar'
import { BACK_GROUP, THIRTY_GROUP } from '../soundsDesk'
import { After } from './After'
import { CastingFace } from './CastingFace'
import { CastingWords } from './castingWords'
import { GameWish } from './GameWish'
import { LeftOut } from './leftOut'
import { LeftOutPanel } from './LeftOutPanel'
import { Notes } from './Notes'
import { Panel } from './Panel'
import { RowBefore, Ten, titleOf } from './TenRow'
import type { Face } from './useFace'
import { StandingWishes, WishForm } from './WishForm'
import { WordsPanel } from './WordsPanel'

/**
 * "Film and notes" (docs/specs/010-audition/audition.md, The face): the film and beside it one page of notes, where
 * whatever is read stands; under both the ten in one row. Only the places of the parts are decided here.
 */

type Props = Pick<PadsProps, 'known'> & {
  readonly face: Face
  readonly moment: Moment
  readonly film: ReactNode
  readonly isNarrow: boolean
  readonly learn: (files: readonly string[]) => void
}

/** What was asked for, and the one place to ask. */
export const Steer = ({ face }: { readonly face: Face }) => {
  if (!face.mayChoose || face.opened !== null) return null
  const { line, wishes, isBehind, casting, asking, isRunning, field, wish, openPanel, cast } = face
  const asked = new Set(wishes.map(({ words }) => words.toLowerCase()))
  const source = face.desk.source()
  return (
    <div className="cast-steer">
      <StandingWishes
        subject="sound"
        hasJudge={face.hasJudge}
        wishes={wishes}
        mayChoose={face.mayChoose}
        onTakeBack={(one) => void casting.takeBack(one)}
        onCast={isBehind && asking === null ? cast : null}
      />
      <WishForm
        subject="sound"
        field={field}
        text={face.draft}
        onText={face.setDraft}
        ready={(line?.suggests ?? []).filter((one) => !asked.has(one.toLowerCase())).slice(0, 3)}
        hand={source?.name ?? null}
        isRunning={isRunning}
        hasJudge={face.hasJudge}
        asking={asking}
        onWish={wish}
        onGame={openPanel.game}
      />
    </div>
  )
}

/** The ways to more of the sound in hand; on a phone with how it is bent, as its bar has no room for that. */
const Ways = ({ face, onTen }: { readonly face: Face; readonly onTen?: () => void }) => (
  <>
    <div className="only-narrow">
      <Slides hand={face.state.hand} onBend={face.desk.bend} />
    </div>
    <Asking
      desk={face.desk}
      maker={face.maker}
      asked={face.asked}
      onAsked={face.setAsked}
      onTen={onTen}
    />
  </>
)

/** What is open in the place of the notes; null when nothing is. */
const Opened = ({ face }: { readonly face: Face }) => {
  const { opened, state, desk, asking, mayChoose, openPanel, maker } = face
  const { hand } = state
  if (opened === null) return null
  const askGame = async (words: string, isAnew: boolean) => {
    if (!(await face.askGame(words, isAnew))) return
    openPanel.close()
    face.setDraft('')
  }
  if (opened.panel === 'more')
    return (
      <Panel title={`More like “${hand?.name ?? ''}”`} onClose={openPanel.close}>
        <Ways face={face} onTen={openPanel.close} />
      </Panel>
    )
  if (opened.panel === 'words') {
    const source = desk.source()
    return source === null ? null : (
      <WordsPanel
        key={source.file}
        subject="sound"
        take={source}
        bare={SoundPrompt.bare}
        makes={{ what: 'Ten from the new words', takes: 'about 1 min' }}
        mayChoose={mayChoose}
        isAsking={asking !== null || maker.get().asking !== null}
        onChange={face.changeWords}
        onMake={(prompt) => {
          face.tenOfWords(prompt)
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
        hand={hand?.file ?? null}
        back={face.back}
        mayChoose={mayChoose}
        isAsking={asking !== null}
        onHear={face.hearLeft}
        onRescue={face.rescue}
        onAgain={() => void face.openPanel.lookWhole()}
        onClose={openPanel.close}
      />
    )
  return 'words' in opened ? (
    <GameWish
      subject="sound"
      words={opened.words}
      open={face.open.length}
      hasJudge={face.hasJudge}
      settled={desk.moments.length - face.open.length}
      asking={asking}
      onAsk={(isAnew) => void askGame(opened.words, isAnew)}
      onClose={openPanel.close}
    />
  ) : null
}

type SideProps = Pick<Props, 'face' | 'moment' | 'isNarrow'>

/** Where the casting stands. Beside a sound in hand only what still changes, or has nothing to hear, keeps its place. */
const Casting = ({ face, moment, isNarrow }: SideProps) => {
  const { state, desk, line, mayChoose, asking, isCut } = face
  const isRead =
    line !== null && CastingWords.isOver(line) && line.shortlist.length > 0 && state.hand !== null
  // On a phone it stands above the ten: one that left as a sound is pressed would move the next one away.
  if (isRead && !state.isThrough && !isNarrow) return null
  return (
    <CastingFace
      subject="sound"
      line={line}
      before={desk.thirty().length}
      lacks={moment.waits}
      hasJudge={face.hasJudge}
      mayChoose={mayChoose}
      asking={asking}
      isCut={isCut}
      onCast={face.cast}
      onStop={face.stop}
      onLeftOut={face.openPanel.left}
    />
  )
}

/** What is said of the sound in hand, or of the moment while there is none. */
const Side = ({ face, moment, isNarrow }: SideProps) => {
  const { state, desk, line, ten, mayChoose } = face
  const { hand } = state
  const heard = hand === null ? null : face.heardOf(hand)
  const outcome = line === null ? null : CastingWords.outcomeOf(line)
  return state.isThrough && ten !== null && line !== null ? (
    <After
      kept={face.keptOfTen}
      of={ten.sounds.length}
      wish={moment.sound?.pool ?? 1}
      passedBy={face.passedBy}
      onHear={desk.pressFile}
    />
  ) : hand === null ? (
    <section className="cast-notes" aria-label="The moment">
      <p className="cast-when">{moment.when}</p>
      {desk.groups().every(({ sounds }) => sounds.length === 0) || outcome !== null ? null : (
        <p className="cast-quiet">
          {face.isAlone
            ? 'Press a sound, or play them in turn.'
            : 'Press a sound, or play the ten in turn. They stand mixed, so that your ear comes first.'}
        </p>
      )}
    </section>
  ) : (
    <Notes
      hand={hand}
      heard={heard?.heard ?? null}
      fit={heard?.fit ?? null}
      refusal={face.casting.refusalOf(state.moment, hand.file)}
      mayChoose={mayChoose}
      hasKeys={!face.isAlone && !isNarrow}
      onRefuse={face.refuse}
      onForgive={face.forgive}
      onMore={face.openPanel.more}
      onWords={face.openPanel.words}
    />
  )
}

/** The rows under the ten: made here, brought back, cast before, and the thirty from before any casting. */
const RowsBelow = ({ face, known, learn }: Pick<Props, 'face' | 'known' | 'learn'>) => {
  const { desk, maker, mayChoose, groups, earlier, isAlone, saidOf } = face
  const pads = { desk, known, mayChoose, onKeep: face.keep, saidOf }
  const second = isAlone ? undefined : groups[1]
  const { hand } = face.state
  const hasMade = desk.rows().length > 0
  const hasRows = hasMade || maker.get().rows.some(({ moment }) => moment === desk.get().moment)
  const thirty = desk.thirty()
  return (
    <div className="face-rows">
      {hasRows && mayChoose ? (
        <section className="face-ways" ref={face.tools} aria-label="More like it">
          <p>
            <b>More like it</b> <span>{hand?.name ?? 'play a sound first'}</span>
          </p>
          <Ways face={face} />
        </section>
      ) : null}
      <MoreSounds
        desk={desk}
        known={known}
        onKeep={face.keep}
        saidOf={saidOf}
        maker={maker}
        learn={learn}
        hearings={face.hearings}
        hasKeys={!isAlone && hasMade}
      />
      {groups.map(({ id, sounds }) => {
        const row = earlier.find((one) => one.id === id)
        if (id !== BACK_GROUP && row === undefined) return null
        const title = row === undefined ? { title: 'Brought back' } : titleOf(row)
        const keysFrom = id === second?.id && id !== BACK_GROUP ? 10 : null
        return (
          <RowBefore
            key={id}
            {...pads}
            {...title}
            sounds={sounds}
            learn={learn}
            keysFrom={keysFrom}
          />
        )
      })}
      {isAlone || thirty.length === 0 ? null : (
        <>
          <button
            type="button"
            className="cast-link face-fold"
            aria-expanded={face.hasThirty}
            {...handsFree}
            onClick={face.turnThirty}
          >
            <ChevronDown aria-hidden /> {CastingWords.count(thirty.length, 'sound')} from before
          </button>
          {face.hasThirty ? (
            <RowBefore
              {...pads}
              title="Made before any casting"
              sounds={groups.find(({ id }) => id === THIRTY_GROUP)?.sounds ?? []}
              learn={learn}
              keysFrom={null}
            />
          ) : null}
        </>
      )}
    </div>
  )
}

/** The moment by name, and the way to where its sounds came from. */
const TitleRow = ({ face, moment }: Pick<Props, 'face' | 'moment'>) => {
  const { line, opened } = face
  return (
    <header className="row-head">
      <h2>{moment.name}</h2>
      <p>{MomentWords.metaOf(moment)}</p>
      {face.desk.choiceAt(moment.id).settled ? <span className="row-done">Settled</span> : null}
      {line === null || line.made === 0 ? null : (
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
      )}
    </header>
  )
}

/** The ten, or the thirty while they stand alone. */
const FirstSounds = ({ face, known }: Pick<Props, 'face' | 'known'>) => {
  const { desk, ten, isAlone, isRunning, mayChoose, saidOf } = face
  const pads = { desk, known, mayChoose, onKeep: face.keep, saidOf }
  const thirty = isAlone ? desk.thirty() : []
  return (
    <div className="face-ten">
      {thirty.length > 0 ? (
        <fieldset className="thirty" aria-label="The thirty from before">
          <Pads {...pads} sounds={thirty} keysFrom={0} />
        </fieldset>
      ) : null}
      {(isRunning && thirty.length === 0) || (ten !== null && ten.sounds.length > 0) ? (
        <Ten
          {...pads}
          sounds={ten?.sounds ?? []}
          isRunning={isRunning}
          keysFrom={isAlone ? null : 0}
        />
      ) : null}
    </div>
  )
}

export const FilmFace = ({ face, moment, film, known, isNarrow, learn }: Props) => {
  const { desk, isAlone, opened } = face
  return (
    <section className="film-face" aria-label={moment.name} data-alone={isAlone || undefined}>
      <output className="visually-hidden">
        {moment.name}: {CastingWords.newsOf('sound', face.line, desk.thirty().length)}
      </output>
      <TitleRow face={face} moment={moment} />
      <div className="face-film">{film}</div>
      {isNarrow && opened === null ? (
        <div className="face-casting">
          <Casting face={face} moment={moment} isNarrow />
        </div>
      ) : null}
      <div className="face-side">
        {opened === null ? (
          <>
            <Side face={face} moment={moment} isNarrow={isNarrow} />
            {isNarrow ? null : <Casting face={face} moment={moment} isNarrow={isNarrow} />}
          </>
        ) : (
          <Opened face={face} />
        )}
        {isNarrow ? null : <Steer face={face} />}
      </div>
      <FirstSounds face={face} known={known} />
      {isNarrow ? (
        <div className="face-pool">
          <Pool
            choice={desk.choiceAt(moment.id)}
            wish={moment.sound?.pool ?? 1}
            mayChoose={face.mayChoose}
            desk={desk}
          />
        </div>
      ) : null}
      <RowsBelow face={face} known={known} learn={learn} />
    </section>
  )
}
