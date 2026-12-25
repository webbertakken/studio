import type { ChosenScript, OpenGame, Recording } from '../../../../shared/audition/auditionApi'
import type { Moment } from '../../../../shared/audition/cueSheet'
import {
  LINES_MOST,
  Script,
  type ScriptChoice,
  type StandingLine,
} from '../../../../shared/audition/scriptChoice'
import type { Ears } from '../ears'
import type { SaveAnswer } from '../soundsDesk'
import { createVoiceDesk, type VoiceState, type VoiceWorld } from './voiceDesk'

/**
 * What a person does at the narrator's lines (docs/specs/010-audition/audition.md, Narration): one moment is open, one
 * line is in hand, and what is written is saved as soon as the person stops. The page draws what it says.
 */

type Saying = {
  readonly line: string
  /** How long it is heard; 0 until it is. */
  readonly seconds: number
  readonly since: number
}

export type ScriptState = VoiceState & {
  readonly moment: string
  readonly hand: string | null
  readonly choices: Readonly<Record<string, ChosenScript>>
  /** What is being written, by line and language, until it is kept. */
  readonly drafts: Readonly<Record<string, string>>
  /** Lines that were added and have no words yet, by moment. */
  readonly begun: Readonly<Record<string, string>>
  readonly saying: Saying | null
  readonly isSayingAll: boolean
  /** What the person should know: a refusal, or something that was not saved. */
  readonly notice: string | null
}

export type ScriptWorld = VoiceWorld & {
  readonly ears: Pick<Ears, 'play' | 'hush'>
  readonly urlOf: (file: string) => string
  readonly save: (moment: string, choice: ScriptChoice, revision: number) => Promise<SaveAnswer>
  /** The game as the studio holds it now: asked for when somebody else wrote first. */
  readonly look: () => Promise<OpenGame | null>
  readonly now: () => number
  readonly newId: () => string
  /** Calls back after so many milliseconds; answers how to call it off. */
  readonly after: (milliseconds: number, then: () => void) => () => void
}

/** What is written is kept this long after the last letter. */
const REST_MS = 900
const GAP_MS = 450
const OLD_VOICE = 'These are the old words. The new ones have no voice yet.'
const STEPS_BACK = 60
const NOTHING: ChosenScript = { ...Script.none, revision: 0 }

const draftKey = (line: string, language: string): string => `${line} ${language}`

export type ScriptDesk = ReturnType<typeof createScriptDesk>

export const createScriptDesk = (game: OpenGame, first: string, world: ScriptWorld) => {
  let state: ScriptState = {
    moment: first,
    hand: null,
    choices: game.scripts,
    drafts: {},
    begun: {},
    saying: null,
    isSayingAll: false,
    recordings: game.recordings,
    voice: null,
    beingSaid: new Set(),
    notice: null,
  }
  let past: readonly { readonly moment: string; readonly choice: ScriptChoice }[] = []
  let callOff: (() => void) | null = null
  let rest: (() => void) | null = null
  /** While a person writes, everything they write is one step to undo. */
  let isWriting = false
  const listeners = new Set<() => void>()
  const saving = new Map<string, Promise<void>>()

  const [voice] = [game.sheet?.languages[0] ?? 'en']
  const moments: readonly Moment[] = game.sheet?.moments.filter((one) => one.narration) ?? []

  const set = (change: Partial<ScriptState>) => {
    state = { ...state, ...change }
    for (const told of listeners) told()
  }

  const choiceAt = (moment: string): ChosenScript => state.choices[moment] ?? NOTHING

  /** The lines of a moment, with one that was only just added at their end. */
  const linesAt = (moment = state.moment): readonly StandingLine[] => {
    const own = moments.find((one) => one.id === moment)
    if (own === undefined) return []
    const lines = Script.linesOf(own, choiceAt(moment))
    const begun = state.begun[moment]
    return begun === undefined || lines.some((one) => one.id === begun)
      ? lines
      : [
          ...lines,
          {
            id: begun,
            words: {},
            today: {},
            isAdded: true,
            isOut: false,
            written: [],
            alsoTheirs: [],
            now: {},
            voices: {},
            was: [],
          },
        ]
  }

  const save = (moment: string) => {
    const send = async () => {
      const { revision, ...choice } = choiceAt(moment)
      const answer = await world.save(moment, choice, revision)
      if (answer.ok) {
        const now = { ...choiceAt(moment), revision: answer.revision }
        set({ choices: { ...state.choices, [moment]: now } })
        return
      }
      const theirs = answer.status === 409 ? await world.look() : null
      if (theirs === null) {
        set({ notice: `Not saved: ${answer.why}` })
        return
      }
      past = past.filter((step) => step.moment !== moment)
      set({
        choices: { ...state.choices, [moment]: theirs.scripts[moment] ?? NOTHING },
        notice: 'Somebody else wrote here meanwhile. These are their lines.',
      })
    }
    saving.set(moment, (saving.get(moment) ?? Promise.resolve()).then(send))
  }

  const choose = (moment: string, choice: ScriptChoice) => {
    const { revision } = choiceAt(moment)
    set({ choices: { ...state.choices, [moment]: { ...choice, revision } } })
    save(moment)
  }

  const voices = createVoiceDesk(game.sheet, world, {
    get: () => state,
    set,
    linesAt: (moment) => linesAt(moment),
    change: (moment, by) => {
      const { revision: _, ...choice } = choiceAt(moment)
      choose(moment, by(choice))
    },
  })

  const step = (change: (choice: ScriptChoice) => ScriptChoice, isMore = false) => {
    const { moment } = state
    const { revision: _, ...before } = choiceAt(moment)
    const after = change(before)
    if (JSON.stringify(after) === JSON.stringify(before)) return
    if (!isMore) past = [...past, { moment, choice: before }].slice(-STEPS_BACK)
    set({ notice: null })
    choose(moment, after)
  }

  const lineOf = (id: string): StandingLine | undefined => linesAt().find((one) => one.id === id)

  /** Saves what is written so far; the fields keep every letter of it, a space at the end too. */
  const keep = () => {
    rest?.()
    rest = null
    const drafts = Object.entries(state.drafts)
    if (drafts.length === 0) return
    const before = past.length
    step(
      (choice) =>
        drafts.reduce((so, [key, text]) => {
          const [id = '', language = ''] = key.split(' ')
          const line = lineOf(id)
          if (line === undefined) return so
          const written = Script.write(so, line, language, text)
          const said = language === voice ? voices.recordingWith(line, text.trim()) : undefined
          return said === undefined ? written : Script.take(written, line, language, said)
        }, choice),
      isWriting,
    )
    isWriting ||= past.length > before
  }

  /** A person is done with writing: what stands is what was kept, and a line without words is gone. */
  const done = () => {
    keep()
    isWriting = false
    const { [state.moment]: _, ...begun } = state.begun
    if (Object.keys(state.drafts).length > 0 || state.moment in state.begun)
      set({ drafts: {}, begun })
  }

  const hold = () => {
    callOff?.()
    callOff = null
    world.ears.hush()
    set({ saying: null, isSayingAll: false })
  }

  /** The recording a line is heard by: its own, or else today's, which may say the old words. */
  const heardOf = (line: StandingLine): string | undefined =>
    line.voices[voice] ?? game.files[line.now[voice] ?? '']

  /** Says a line; answers how long it is heard. `asked` is another recording of it, to compare. */
  const say = async (id: string, asked?: string): Promise<number> => {
    const line = lineOf(id)
    const file = asked ?? (line === undefined ? undefined : heardOf(line))
    if (line === undefined || file === undefined) {
      set({ hand: id, saying: null, notice: 'This line has no voice yet.' })
      return 0
    }
    set({
      hand: id,
      notice: asked === undefined && Script.voiceOf(line, voice) === null ? OLD_VOICE : null,
      saying: { line: id, seconds: 0, since: world.now() },
    })
    const seconds = await world.ears.play({
      url: world.urlOf(file),
      semitones: 0,
      stretch: 1,
      gain: 1,
    })
    if (state.saying?.line !== id) return seconds
    set(
      seconds === 0
        ? { saying: null, notice: 'This line could not be loaded. Press it again.' }
        : { saying: { line: id, seconds, since: world.now() } },
    )
    return seconds
  }

  const sayAlone = async (id: string, asked?: string) => {
    const seconds = await say(id, asked)
    if (state.saying?.line === id && seconds > 0)
      callOff = world.after(seconds * 1000, () => set({ saying: null }))
  }

  const sayOn = async (ids: readonly string[]) => {
    const [id, ...others] = ids
    if (id === undefined) {
      set({ saying: null, isSayingAll: false })
      return
    }
    const seconds = await say(id)
    if (!state.isSayingAll || state.hand !== id) return
    callOff = world.after(seconds * 1000 + GAP_MS, () => void sayOn(others))
  }

  /** Has a line said, and hears it at once when the person still stands there and nothing else is heard. */
  const sayAgain = async (id: string) => {
    done()
    const moment = moments.find((one) => one.id === state.moment)
    if (moment === undefined) return
    hold()
    const isSaid = await voices.say(moment, id)
    if (isSaid && state.moment === moment.id && state.saying === null) void sayAlone(id)
  }

  /** Has every line said that waits for a voice, one after the other, until one is refused. */
  const sayWaiting = async () => {
    done()
    for (const { moment, line } of voices.waiting(moments))
      if (!(await voices.say(moment, line))) return
  }

  const go = (moment: string) => {
    done()
    hold()
    set({ moment, hand: null, notice: null })
  }

  return {
    moments,
    listen: (told: () => void) => {
      listeners.add(told)
      return () => listeners.delete(told)
    },
    get: () => state,
    choiceAt,
    linesAt,
    /** The words of a line as they stand on the page, with what is being written. */
    wordsOf: ({ id, words }: StandingLine, language: string): string =>
      state.drafts[draftKey(id, language)] ?? words[language] ?? '',
    open: go,
    pickUp: (id: string) => {
      if (state.hand !== id) set({ hand: id, notice: null })
    },
    /** Says a line, or falls silent when it is that one that is said. */
    press: (id: string | undefined) => {
      if (id === undefined) return
      const isSaid = state.saying?.line === id
      hold()
      if (!isSaid) void sayAlone(id)
    },
    all: () => {
      if (state.isSayingAll) {
        hold()
        return
      }
      hold()
      set({ isSayingAll: true })
      void sayOn(
        linesAt()
          .filter((one) => !one.isOut && heardOf(one) !== undefined)
          .map((one) => one.id),
      )
    },
    walk: (by: 1 | -1) => {
      const lines = linesAt()
      const here = lines.findIndex((one) => one.id === state.hand)
      const next = lines[here === -1 ? (by === 1 ? 0 : lines.length - 1) : here + by]
      if (next === undefined) return
      hold()
      void say(next.id)
    },
    write: (id: string, language: string, text: string) => {
      set({ drafts: { ...state.drafts, [draftKey(id, language)]: text } })
      rest?.()
      rest = world.after(REST_MS, keep)
    },
    done,
    restore: (id: string) => {
      done()
      const line = lineOf(id)
      if (line !== undefined) step((choice) => Script.restore(choice, line))
    },
    leaveOut: (id: string, isOut: boolean) => {
      done()
      const line = lineOf(id)
      if (line !== undefined) step((choice) => Script.leaveOut(choice, line, isOut))
    },
    voices,
    sayAgain,
    sayWaiting,
    /** Hears one recording of a line beside the others; what the line says stays as it is. */
    hear: (id: string, recording: Recording | null) => {
      hold()
      void sayAlone(id, recording?.file ?? game.files[lineOf(id)?.now[voice] ?? ''])
    },
    /** Takes a recording with its words; null for the game's own words and today's recording. */
    take: (id: string, recording: Recording | null) => {
      done()
      const line = lineOf(id)
      if (line === undefined) return
      step((choice) =>
        recording === null
          ? Script.takeToday(choice, line, voice)
          : Script.take(choice, line, voice, recording),
      )
    },
    /** Begins a line the game does not have; it stands once words are written in it. */
    add: () => {
      done()
      if (linesAt().length >= LINES_MOST) {
        set({ notice: `A moment holds at most ${LINES_MOST} lines.` })
        return
      }
      const id = `own-${world.newId()}`
      set({ begun: { ...state.begun, [state.moment]: id }, hand: id, notice: null })
    },
    /** Settles the moment and answers the next that is open, or null when none is left. */
    settle: (): string | null => {
      done()
      if (!choiceAt(state.moment).settled) step(Script.settle)
      const here = moments.findIndex((one) => one.id === state.moment)
      const others = [...moments.slice(here + 1), ...moments.slice(0, here)]
      return others.find((one) => !choiceAt(one.id).settled)?.id ?? null
    },
    /** Takes the last step back, in the moment it was made in; answers that moment. */
    undo: (): string | null => {
      done()
      const last = past.at(-1)
      if (last === undefined) return null
      past = past.slice(0, -1)
      choose(last.moment, last.choice)
      return last.moment
    },
    canUndo: () => past.length > 0,
    leave: () => {
      done()
      hold()
    },
  }
}
