import type { SoundIdea } from '../../../../shared/audition/auditionApi'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import type { CastingDesk } from './castingDesk'
import { CastingWords } from './castingWords'
import { SUBJECT_WORDS } from './subjectWords'

/**
 * What a person does with castings, whether of sounds or of songs (docs/specs/010-audition/audition.md, A casting on the
 * page; Saying what is wanted). Each reads the page as it is pressed, so that it stays the same all along.
 */

type World = {
  readonly subject: JudgeSubject
  readonly casting: CastingDesk
  /** The moment on the screen. */
  readonly here: () => string
  readonly say: (notice: string) => void
  readonly game: () => { readonly open: readonly string[]; readonly uncast: readonly string[] }
}

export const castingStepsOf = ({ subject, casting, here, say, game }: World) => {
  const { at } = SUBJECT_WORDS[subject]
  return {
    cast: () => void casting.cast(here()),
    /** Casts what stands there anew, which knows by then what was turned down. */
    castAnew: () => void casting.cast(here(), { anew: true }),
    stop: () => void casting.stop(here()),
    stopAll: () => void casting.stopAll(),
    castAll: async (): Promise<void> => {
      const { uncast } = game()
      const begun = await casting.castAll(uncast)
      if (begun !== null)
        say(
          `${CastingWords.count(begun, at)} being cast, ${CastingWords.costOf(subject, uncast.length).takes}. It goes on without this page.`,
        )
    },
    /** Fetches every take of the newest casting; answers whether they are there. */
    lookWhole: async (): Promise<boolean> => {
      const line = casting.get().newest[here()]
      return line === undefined || (await casting.lookWhole(line.id)) !== null
    },
    /** Asks for the whole game; answers whether it was kept. */
    askGame: async (words: string, isAnew: boolean): Promise<boolean> => {
      const begun = await casting.wishForGame(words, isAnew ? game().open : [])
      if (begun === null) return false
      say(
        begun === 0
          ? 'Asked. Every casting from now on knows of it.'
          : `Asked. ${CastingWords.count(begun, at)} cast anew; what you kept stays.`,
      )
      return true
    },
    changeWords: async (from: SoundIdea, words: string): Promise<string | null> =>
      (await casting.changeWords(here(), from, words))?.prompt ?? null,
    wish: (words: string, from: SoundIdea | null): Promise<boolean> =>
      from === null ? casting.wish(here(), words) : casting.wish(here(), words, from),
    /** What is said when `Enter` finds no other moment that waits. */
    nothingNext: (): string => {
      if (game().open.length === 0) return `Every ${at} is settled.`
      return casting.running().length > 0
        ? `No other ${at} waits for you. The rest is being cast.`
        : `No other ${at} has ${SUBJECT_WORDS[subject].one}s to hear.`
    },
  } as const
}
