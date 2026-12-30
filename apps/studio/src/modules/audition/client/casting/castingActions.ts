import { SoundPrompt } from '../../../../shared/audition/soundPrompt'
import type { RefusedFor } from '../../../../shared/casting/steering'
import type { SoundMaker } from '../soundMaker'
import { castingStepsOf } from './castingSteps'
import type { LeftTake } from './leftOut'
import { factsOf } from './momentFacts'
import type { Desks } from './useCasting'
import type { Scope } from './WishForm'

/**
 * What a person does at the moment on the screen that takes both desks (docs/specs/010-audition/audition.md, A casting
 * on the page; Saying what is wanted). Each reads the desks as it is pressed, so that it stays the same all along.
 */

export type CastingActions = ReturnType<typeof castingActionsOf>

export const castingActionsOf = (desks: Desks, maker: SoundMaker) => {
  const { desk, casting, learnLeft } = desks
  const here = () => desk.get().moment
  const steps = castingStepsOf({
    subject: 'sound',
    casting,
    here,
    say: desk.say,
    game: () => factsOf(desks),
  })

  /** Brings a take back that a casting left out; answers whether it stands there. */
  const rescue = async (take: Pick<LeftTake, 'id' | 'file'>): Promise<boolean> => {
    const { whole } = factsOf(desks)
    return whole !== null && (await casting.rescue(whole, take)) !== null
  }

  const keep = async (): Promise<void> => {
    const sound = desk.meant()
    if (sound === null || sound.kind === 'today') return
    const { moment, whole, back } = factsOf(desks)
    const left = back.includes(sound.file)
      ? undefined
      : whole?.takes.find((one) => one.file === sound.file && !one.isListed)
    if (left !== undefined && !(await rescue({ id: left.id, file: sound.file }))) return
    const wasRefused = casting.refusalOf(moment, sound.file) !== null
    if (wasRefused) casting.forgive(moment, sound.file)
    desk.pool(wasRefused)
  }

  return {
    ...steps,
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
      return steps.wish(
        words,
        source === null ? null : { name: source.name, prompt: source.prompt },
      )
    },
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
      const { standing } = factsOf(desks)
      const next =
        desk.settle((id) => standing(id) === 'waits') ??
        // Of those that are being cast the first good ones can be heard already.
        desk.settle((id) => desk.takesAt(id).length > 0)
      if (next === null) desk.say(steps.nothingNext())
      return next
    },
  } as const
}
