import type { SoundIdea } from '../../../../shared/audition/auditionApi'
import type { RefusedFor } from '../../../../shared/casting/steering'
import { castingStepsOf } from '../casting/castingSteps'
import type { LeftTake } from '../casting/leftOut'
import type { Scope } from '../casting/WishForm'
import { factsOf } from './songFacts'
import type { SongDesks } from './useSongDesks'

/**
 * What a person does at the place on the screen that takes both desks (docs/specs/010-audition/audition.md, Music). Each
 * reads the desks as it is pressed, so that it stays the same all along.
 */

export type SongActions = ReturnType<typeof songActionsOf>

export const songActionsOf = (desks: SongDesks) => {
  const { desk, casting, order, isCast } = desks
  const here = () => desk.get().place
  const steps = castingStepsOf({
    subject: 'music',
    casting,
    here,
    say: desk.say,
    game: () => factsOf(desks),
  })

  /** The song in hand as the words it was asked for with. */
  const source = (): SoundIdea | null => {
    const song = desk.inHand()
    return song === null ? null : { name: song.title, prompt: song.prompt }
  }

  const isIn = (file: string): boolean => desk.choiceAt(here()).pool.includes(file)

  /** The take that the newest casting left out, so that the game does not hold it; undefined when it can be kept as it is. */
  const leftOf = async (file: string) => {
    const { line, earlier, back } = factsOf(desks)
    if (line === null || !isCast(file) || isIn(file) || back.includes(file)) return undefined
    if ([line, ...earlier].some(({ shortlist }) => shortlist.some((one) => one.file === file)))
      return undefined
    const { wholes } = casting.get()
    const whole = wholes[line.id] ?? (await casting.lookWhole(line.id))
    const take = whole?.takes.find((one) => one.file === file)
    return whole && take ? { whole, id: take.id } : undefined
  }

  const keep = async (file: string | null): Promise<void> => {
    if (file === null) {
      desk.turn(null)
      return
    }
    const left = await leftOf(file)
    if (left !== undefined && (await casting.rescue(left.whole, { id: left.id, file })) === null)
      return
    const wasRefused = casting.refusalOf(here(), file) !== null
    if (wasRefused) casting.forgive(here(), file)
    desk.turn(file, wasRefused)
  }

  /** Turns a song down and takes it out of what the game plays; that is one step. */
  const turnDown = (file: string, name: string, why: RefusedFor | null) => {
    casting.refuse(here(), { file, name }, why)
    if (isIn(file)) desk.turn(file, true)
  }

  return {
    ...steps,
    /** Keeps the song that is named or that a key means, or takes it out; one that was turned down is taken back with it. */
    keep: (file: string | null = desk.meant()) => void keep(file),
    /** Turns the song a key means down, and takes it out; the same reason once more takes that back. */
    refuse: (why: RefusedFor) => {
      const file = desk.meant()
      const song = desk.songOf(file)
      if (file === null || song === undefined) return
      if (casting.refusalOf(here(), file)?.why === why) {
        casting.forgive(here(), file)
        return
      }
      turnDown(file, song.title, why)
    },
    /** Does not pick the song that is named or that a key means, without a reason; again, it takes that back. */
    not: (file: string | null = desk.meant()) => {
      const song = desk.songOf(file)
      if (file === null || song === undefined) desk.say('Press a song first.')
      else if (casting.refusalOf(here(), file) !== null) casting.forgive(here(), file)
      else turnDown(file, song.title, null)
    },
    forgive: () => {
      const { hand } = desk.get()
      if (hand !== null) casting.forgive(here(), hand)
    },
    rescue: (take: LeftTake) => {
      const { whole } = factsOf(desks)
      if (whole !== null) void casting.rescue(whole, take)
    },
    hearLeft: (take: LeftTake) => desk.press(take.file),
    wish: (words: string, scope: Exclude<Scope, 'game'>): Promise<boolean> =>
      steps.wish(words, scope === 'one' ? source() : null),
    source,
    /** New songs of words that were written here: a casting that begins at them. */
    songsOfWords: (prompt: string) => {
      const from = source()
      if (from !== null) void casting.cast(here(), { from: { ...from, prompt }, anew: true })
    },
    /** Has the rows stand as the judge has them now. */
    showOrder: () => {
      const { line } = factsOf(desks)
      if (line !== null) order.show(line)
    },
    /** Settles what holds a song, and answers the next place that waits; null, and said, when none does. */
    settle: (): string | null => {
      const { standing } = factsOf(desks)
      const next = desk.settle((id) => standing(id) === 'waits') ?? desk.settle()
      if (next === null && desk.choiceAt(here()).settled) desk.say(steps.nothingNext())
      return next
    },
  } as const
}
