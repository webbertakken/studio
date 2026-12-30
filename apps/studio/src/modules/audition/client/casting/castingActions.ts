import type { SoundIdea } from '../../../../shared/audition/auditionApi'
import { SoundPrompt } from '../../../../shared/audition/soundPrompt'
import type { RefusedFor } from '../../../../shared/casting/steering'
import type { SoundMaker } from '../soundMaker'
import { CastingWords } from './castingWords'
import type { LeftTake } from './leftOut'
import { factsOf } from './momentFacts'
import type { Desks } from './useCasting'
import type { Scope } from './WishForm'

/**
 * What a person does at the moment on the screen that takes both desks (docs/specs/010-audition/audition.md, A casting
 * on the page; Saying what is wanted). Each reads the desks as it is pressed, so that it stays the same all along.
 */

export type CastingActions = ReturnType<typeof castingActionsOf>

export const castingActionsOf = ({ desk, casting, learnLeft }: Desks, maker: SoundMaker) => {
  const here = () => desk.get().moment

  /** Brings a take back that a casting left out; answers whether it stands there. */
  const rescue = async (take: Pick<LeftTake, 'id' | 'file'>): Promise<boolean> => {
    const { whole } = factsOf({ desk, casting })
    return whole !== null && (await casting.rescue(whole, take)) !== null
  }

  const keep = async (): Promise<void> => {
    const sound = desk.meant()
    if (sound === null || sound.kind === 'today') return
    const { moment, whole, back } = factsOf({ desk, casting })
    const left = back.includes(sound.file)
      ? undefined
      : whole?.takes.find((one) => one.file === sound.file && !one.isListed)
    if (left !== undefined && !(await rescue({ id: left.id, file: sound.file }))) return
    const wasRefused = casting.refusalOf(moment, sound.file) !== null
    if (wasRefused) casting.forgive(moment, sound.file)
    desk.pool(wasRefused)
  }

  /** What is said when `Enter` finds no other moment that waits. */
  const nothingNext = (): string => {
    if (factsOf({ desk, casting }).open.length === 0) return 'Every moment is settled.'
    return casting.running().length > 0
      ? 'No other moment waits for you. The rest is being cast.'
      : 'No other moment has sounds to hear.'
  }

  return {
    cast: () => void casting.cast(here()),
    stop: () => void casting.stop(here()),
    stopAll: () => void casting.stopAll(),
    castAll: async (): Promise<void> => {
      const { uncast } = factsOf({ desk, casting })
      const begun = await casting.castAll(uncast)
      if (begun !== null)
        desk.say(
          `${CastingWords.count(begun, 'moment')} being cast, ${CastingWords.costOf(uncast.length).takes}. It goes on without this page.`,
        )
    },
    lookWhole: async (): Promise<boolean> => {
      const { line } = factsOf({ desk, casting })
      return line === null || (await casting.lookWhole(line.id)) !== null
    },
    /** Keeps the sound that a key means, or takes it out; one that was turned down is taken back in the same step. */
    keep: () => void keep(),
    /** Turns the sound a key means down; the same reason once more takes that back. */
    refuse: (why: RefusedFor) => {
      const sound = desk.meant()
      if (sound === null || sound.kind === 'today') return
      const { file, name } = sound
      if (casting.refusalOf(here(), file)?.why === why) {
        casting.forgive(here(), file)
        return
      }
      casting.refuse(here(), { file, name }, why)
      desk.dropFile(file)
    },
    forgive: () => {
      const { hand } = desk.get()
      if (hand !== null) casting.forgive(here(), hand.file)
    },
    rescue: (take: LeftTake) => {
      learnLeft(take)
      void rescue(take)
    },
    hearLeft: (take: LeftTake) => {
      learnLeft(take)
      desk.pressFile(take.file)
    },
    wish: (words: string, scope: Exclude<Scope, 'game'>): Promise<boolean> => {
      const source = scope === 'one' ? desk.source() : null
      return source === null
        ? casting.wish(here(), words)
        : casting.wish(here(), words, { name: source.name, prompt: source.prompt })
    },
    /** Asks for the whole game; answers whether it was kept. */
    askGame: async (words: string, isAnew: boolean): Promise<boolean> => {
      const { open } = factsOf({ desk, casting })
      const begun = await casting.wishForGame(words, isAnew ? open : [])
      if (begun === null) return false
      desk.say(
        begun === 0
          ? 'Asked. Every casting from now on knows of it.'
          : `Asked. ${CastingWords.count(begun, 'moment')} cast anew; what you kept stays.`,
      )
      return true
    },
    changeWords: async (from: SoundIdea, words: string): Promise<string | null> =>
      (await casting.changeWords(here(), from, words))?.prompt ?? null,
    /** Ten of words that were written here, in a row of their own. */
    tenOfWords: (prompt: string) => {
      const [row, source] = [desk.begin('words', 0), desk.source()]
      if (row === null || source === null) return
      const { far: _, ...asWritten } = row
      void maker.ten({
        moment: here(),
        row: asWritten,
        from: { name: source.name, prompt: SoundPrompt.tagged(prompt) },
        areWritten: true,
        names: [...desk.takeNames().values()],
      })
    },
    /** Settles what holds a sound, and answers the next moment that waits; null, and said, when none does. */
    settle: (): string | null => {
      const { standing } = factsOf({ desk, casting })
      const next =
        desk.settle((id) => standing(id) === 'waits') ??
        // Of those that are being cast the first good ones can be heard already.
        desk.settle((id) => desk.takesAt(id).length > 0)
      if (next === null) desk.say(nothingNext())
      return next
    },
  } as const
}
