import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { inView } from '../../../../client/inView'
import { useRoom } from '../../../../design/useRoom'
import type { OpenGame } from '../../../../shared/audition/auditionApi'
import type { CueSheet, Moment } from '../../../../shared/audition/cueSheet'
import type { AuditionClient } from '../auditionClient'
import { createEars, type Ears, type Known } from '../ears'
import { GameHead, type Tab, type TabCount } from '../GameHead'
import type { Command } from '../keys'
import { MomentPicture } from '../MomentPicture'
import { MomentWords } from '../momentWords'
import { after, fetchBytes } from '../pageWorld'
import { RoundPlan } from '../round/roundPlan'
import { createSoundShelf } from '../soundShelf'
import { Strip } from '../Strip'
import { useKeyboard } from '../useKeyboard'
import { newId } from '../useSoundMaker'
import { Lines } from './Lines'
import { LineWords } from './lineWords'
import { ScriptBar } from './ScriptBar'
import { createScriptDesk, type ScriptDesk } from './scriptDesk'

/**
 * The narrator's lines of one moment (docs/specs/010-audition/audition.md, Narration): what happens on the left, what is
 * said there on the right, the game as a strip above, and what comes next below.
 */

/** How many of the moments that follow are shown, so that a line is written with the next one in sight. */
const NEXT_SHOWN = 2

type Props = {
  readonly game: OpenGame
  readonly sheet: CueSheet
  readonly moment: string
  readonly client: Pick<AuditionClient, 'fileUrl' | 'write' | 'open' | 'voice' | 'say'>
  /** The other tabs, with what is settled in them. */
  readonly tabs: readonly TabCount[]
  readonly onTab: (tab: Tab) => void
  readonly onMoment: (moment: string) => void
  readonly onRound: (from: string, round: string) => void
  readonly onGames: () => void
  readonly access: ReactNode
  readonly openEars?: () => Ears
}

/** How long the recordings last and how they go, as each arrives. */
const useKnown = (ears: Ears, files: readonly string[], urlOf: (file: string) => string) => {
  const [known, setKnown] = useState<ReadonlyMap<string, Known | null>>(new Map())
  const wanted = files.join(' ')
  useEffect(() => {
    let isHere = true
    const learn = async (file: string) => {
      const sound = await ears.ready(urlOf(file))
      if (isHere) setKnown((before) => new Map(before).set(file, sound))
    }
    for (const file of wanted.split(' ')) if (file !== '') void learn(file)
    return () => {
      isHere = false
    }
  }, [ears, urlOf, wanted])
  return known
}

/** The moments that follow, to be read; a press on one opens it. */
const Following = ({
  desk,
  moments,
  language,
  onMoment,
}: {
  readonly desk: ScriptDesk
  readonly moments: readonly Moment[]
  readonly language: string
  readonly onMoment: (moment: string) => void
}) =>
  moments.map((moment) => (
    <section key={moment.id} className="script-next" aria-label={moment.name}>
      <header>
        <h3>
          <button type="button" onClick={() => onMoment(moment.id)}>
            {moment.name}
          </button>
        </h3>
        <p>{LineWords.metaOf(moment)}</p>
      </header>
      <ol>
        {desk
          .linesAt(moment.id)
          .filter((line) => !line.isOut)
          .map((line) => (
            <li key={line.id}>{line.words[language]}</li>
          ))}
      </ol>
    </section>
  ))

export const NarrationPage = (props: Props) => {
  const { game, sheet, moment: asked, client, tabs, onMoment, onRound } = props
  const { id, name, may } = game.game
  const mayChoose = may !== 'listens'
  const [ears] = useState(() => props.openEars?.() ?? createEars(createSoundShelf(fetchBytes)))
  const urlOf = useMemo(() => (file: string) => client.fileUrl(id, file), [client, id])
  const [desk] = useState(() =>
    createScriptDesk(game, asked, {
      ears,
      urlOf,
      save: async (moment, choice, revision) => {
        const kept = await client.write(id, moment, choice, revision)
        return kept.ok
          ? { ok: true, revision: kept.value.revision }
          : { ok: false, status: kept.status, why: kept.error.error }
      },
      look: async () => {
        const looked = await client.open(id)
        return looked.ok ? looked.value : null
      },
      now: () => performance.now(),
      newId,
      after,
      newCall: () => crypto.randomUUID(),
      askVoice: async () => {
        const voice = await client.voice(id)
        return voice.ok ? voice.value : null
      },
      say: async (at, line, call) => {
        const said = await client.say(id, at, line, call)
        return said.ok
          ? { ok: true, ...said.value }
          : { ok: false, why: said.error.error, isHeard: said.status !== 0 }
      },
    }),
  )
  const state = useSyncExternalStore(desk.listen, desk.get)
  const groups = useMemo(() => MomentWords.groupsOf(sheet, 'narration'), [sheet])
  const rounds = useMemo(
    () =>
      RoundPlan.of(sheet).filter(
        ({ film, sounds }) => game.files[film] !== undefined && sounds.length > 0,
      ),
    [sheet, game],
  )
  const pathUrl = (path: string) => {
    const file = game.files[path]
    return file === undefined ? null : urlOf(file)
  }

  useEffect(() => {
    if (desk.get().moment !== asked) desk.open(asked)
  }, [desk, asked])
  useEffect(() => desk.leave, [desk])
  useEffect(() => {
    if (mayChoose) void desk.voices.meet()
  }, [desk, mayChoose])

  const commands = useMemo(
    (): Readonly<Partial<Record<Command, () => void>>> => ({
      back: () => desk.walk(-1),
      on: () => desk.walk(1),
      all: desk.all,
      round: () => {
        const [first] = rounds
        if (first !== undefined) onRound(desk.get().moment, first.id)
      },
      ...(mayChoose
        ? {
            settle: () => {
              const next = desk.settle()
              if (next !== null) onMoment(next)
            },
            undo: () => {
              const back = desk.undo()
              if (back !== null) onMoment(back)
            },
          }
        : {}),
    }),
    [desk, mayChoose, onMoment, onRound, rounds],
  )
  const onCommand = useMemo(() => (command: Command) => commands[command]?.(), [commands])
  const onPlace = useMemo(() => (place: number) => desk.press(desk.linesAt()[place]?.id), [desk])
  useKeyboard(onPlace, onCommand)

  const here = desk.moments.findIndex((one) => one.id === state.moment)
  const moment = desk.moments[here]
  const [voice] = sheet.voices
  const [language = 'en'] = sheet.languages
  const known = useKnown(
    ears,
    desk
      .linesAt()
      .flatMap((line) => [
        game.files[line.now[language] ?? ''] ?? [],
        desk.voices.recordingsOf(line).map((one) => one.file),
      ])
      .flat(),
    urlOf,
  )
  const waiting = desk.voices.waiting(desk.moments)
  const characters = waiting.reduce((sum, one) => sum + one.cost, 0)
  const cover = sheet.moments.find((one) => one.picture !== undefined)?.picture
  const coverUrl = cover ? pathUrl(cover.src) : null
  useRoom(moment?.picture ? pathUrl(moment.picture.src) : coverUrl)
  if (moment === undefined) return <p className="page-quiet">This game has no line to say.</p>

  const { saying } = state
  const { settled } = desk.choiceAt(moment.id)
  return (
    <div className="audition" {...inView('Moment', props.moment)}>
      <GameHead
        name={name}
        cover={coverUrl}
        here="narration"
        unsaved={state.unsaved}
        tabs={tabs.map((one) =>
          one.tab === 'narration'
            ? { ...one, settled: desk.moments.filter((of) => desk.choiceAt(of.id).settled).length }
            : one,
        )}
        onTab={props.onTab}
        onGames={props.onGames}
        access={props.access}
      />
      <div className="app-body way-desk">
        <Strip
          rounds={rounds}
          cover={coverUrl}
          groups={groups}
          here={moment.id}
          stateOf={(of) => {
            const { settled: isSettled, lines } = desk.choiceAt(of)
            return isSettled ? 'settled' : lines.length > 0 ? 'some' : 'open'
          }}
          urlOf={pathUrl}
          onOpen={onMoment}
          onRound={(to) => onRound(moment.id, to)}
        />
        <div className="desk-one">
          <section className="row" data-tab="narration" data-live aria-label={moment.name}>
            <header className="row-head">
              <h2>{moment.name}</h2>
              <p>{LineWords.metaOf(moment)}</p>
              {settled ? <span className="row-done">Settled</span> : null}
            </header>
            <MomentPicture
              key={moment.id}
              moment={moment}
              round={[]}
              view="near"
              onView={() => undefined}
              urlOf={pathUrl}
              sounding={saying === null ? null : { ...saying, id: saying.line, turn: 0 }}
              onPress={desk.all}
            />
            <Lines
              desk={desk}
              languages={sheet.languages}
              mayChoose={mayChoose}
              moment={moment}
              // A sheet names its files by their paths, a recording by its bytes.
              knownOf={(file) => known.get(game.files[file] ?? file) ?? null}
            />
          </section>
          <Following
            desk={desk}
            moments={desk.moments.slice(here + 1, here + 1 + NEXT_SHOWN)}
            language={language}
            onMoment={onMoment}
          />
        </div>
      </div>
      <output className="aud-notice">
        {state.notice === null ? null : <span>{state.notice}</span>}
      </output>
      <ScriptBar
        voice={voice}
        languages={sheet.languages}
        isSayingAll={state.isSayingAll}
        mayChoose={mayChoose}
        canUndo={desk.canUndo()}
        onCommand={onCommand}
        studio={state.voice}
        waiting={{ lines: waiting.length, characters }}
        whyNot={desk.voices.whyNot(characters)}
        isBeingSaid={state.beingSaid.size > 0}
        onSayWaiting={() => void desk.sayWaiting()}
      />
    </div>
  )
}
