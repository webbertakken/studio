import type {
  AskedVoice,
  Recording,
  SaidLine,
  StudioVoice,
} from '../../../../shared/audition/auditionApi'
import type { CueSheet, Moment } from '../../../../shared/audition/cueSheet'
import { SaidWords } from '../../../../shared/audition/saidWords'
import {
  Script,
  type ScriptChoice,
  type StandingLine,
} from '../../../../shared/audition/scriptChoice'
import { LineWords } from './lineWords'

/**
 * Lines said again in the game's own voice (docs/specs/010-audition/audition.md, Narration; Money): what it costs is known
 * before it is asked, one press is paid for once, and what was said stays at hand beside today's recording.
 */

export type VoiceState = {
  /** The lines that were said again, in the order they were. */
  readonly recordings: readonly Recording[]
  /** What the studio's voice may still say; null until it is known, and for who may only listen. */
  readonly voice: StudioVoice | null
  /** The lines the voice is asked for now. */
  readonly beingSaid: ReadonlySet<string>
}

export type VoiceWorld = {
  /** An id for one call to the voice. */
  readonly newCall: () => string
  /** What the voice may still say; null when the studio does not answer. */
  readonly askVoice: () => Promise<StudioVoice | null>
  readonly say: (moment: string, line: string, asked: AskedVoice) => Promise<SayAnswer>
}

/** `isHeard` is false when the studio may have said it without this page hearing of it. */
export type SayAnswer =
  | ({ readonly ok: true } & SaidLine)
  | { readonly ok: false; readonly why: string; readonly isHeard: boolean }

/** The script the voices belong to. */
type ScriptOf = {
  readonly get: () => VoiceState
  readonly set: (change: Partial<VoiceState> & { readonly notice?: string | null }) => void
  readonly linesAt: (moment: string) => readonly StandingLine[]
  readonly change: (moment: string, by: (choice: ScriptChoice) => ScriptChoice) => void
}

/** A line that has words and no voice for them. */
type Waiting = { readonly moment: Moment; readonly line: string; readonly cost: number }

const costOf = (moment: Moment, words: string): number => SaidWords.of(moment, words.trim()).length

export type VoiceDesk = ReturnType<typeof createVoiceDesk>

export const createVoiceDesk = (sheet: CueSheet | null, world: VoiceWorld, script: ScriptOf) => {
  const language = sheet?.languages[0] ?? 'en'
  /** The id of a call whose answer never came, by line and words: asked again, it is paid for once. */
  const unanswered = new Map<string, string>()

  const canSay = (moment: Moment): boolean =>
    sheet !== null && (SaidWords.voiceOf(sheet, moment)?.speaks.includes(language) ?? false)

  const recordingsOf = ({ id, was }: Pick<StandingLine, 'id' | 'was'>): readonly Recording[] =>
    script
      .get()
      .recordings.filter(
        (one) => one.language === language && (one.line === id || was.includes(one.line)),
      )

  const say = async (moment: Moment, id: string): Promise<boolean> => {
    const lineNow = () => script.linesAt(moment.id).find((one) => one.id === id)
    const words = lineNow()?.words[language]
    if (words === undefined || script.get().beingSaid.has(id)) return false
    const key = `${id} ${words}`
    const call = unanswered.get(key) ?? world.newCall()
    unanswered.set(key, call)
    script.set({ beingSaid: new Set([...script.get().beingSaid, id]), notice: null })
    const answer = await world.say(moment.id, id, { id: call, language, words })
    const beingSaid = new Set([...script.get().beingSaid].filter((one) => one !== id))
    if (!answer.ok) {
      if (answer.isHeard) unanswered.delete(key)
      script.set({ beingSaid, notice: `Not said: ${answer.why}` })
      return false
    }
    unanswered.delete(key)
    const { voice, recordings } = script.get()
    script.set({
      beingSaid,
      recordings: [...recordings.filter((one) => one.id !== call), answer.recording],
      voice: voice === null ? null : { ...voice, left: answer.left },
    })
    const line = lineNow()
    if (line?.words[language] === words)
      script.change(moment.id, (choice) => Script.take(choice, line, language, answer.recording))
    return true
  }

  return {
    /** Asks what the voice may still say. */
    meet: async () => script.set({ voice: await world.askVoice() }),
    canSay,
    costOf,
    recordingsOf,
    /** The recording of these very words, when the line was said with them before. */
    recordingWith: (line: Pick<StandingLine, 'id' | 'was'>, words: string): Recording | undefined =>
      recordingsOf(line).findLast((one) => one.words === words),
    /** Why so many characters cannot be said now, in words; null when they can. */
    whyNot: (characters: number): string | null => {
      const { voice } = script.get()
      if (voice === null) return null
      if (voice.standing !== 'ready') return LineWords.SILENT[voice.standing]
      return characters > voice.left ? `only ${LineWords.characters(voice.left)} left` : null
    },
    say,
    /** The lines of these moments that have words and no voice for them. */
    waiting: (moments: readonly Moment[]): readonly Waiting[] =>
      moments.filter(canSay).flatMap((moment) =>
        script.linesAt(moment.id).flatMap((line) => {
          const words = line.words[language] ?? ''
          return line.isOut || words === '' || Script.voiceOf(line, language) !== null
            ? []
            : [{ moment, line: line.id, cost: costOf(moment, words) }]
        }),
      ),
  }
}
