import { SoundNames } from '../../../../shared/audition/soundNames'
import type { CastTake, WholeCasting } from '../../../../shared/casting/castingApi'

/** Where the ten came from (docs/specs/010-audition/audition.md, A casting on the page): by pass and by idea. */

export type LeftTake = {
  readonly id: string
  readonly file: string
  readonly name: string
  readonly prompt: string
  readonly why: string
}

export type LeftIdea = {
  readonly id: string
  readonly name: string
  /** The name of the idea it was written anew from. */
  readonly from: string | null
  readonly listed: number
  readonly takes: readonly LeftTake[]
  /** What never reached an ear, as reasons with how often: "silent 2". */
  readonly unheard: readonly string[]
}

export type LeftPass = {
  readonly made: number
  readonly heard: number
  readonly ideas: readonly LeftIdea[]
}

const nameOf = (idea: string, take: CastTake): string => {
  const nth = Number(take.id.split('-')[1] ?? 1)
  return nth === 1 ? idea : SoundNames.nthTry(idea, nth)
}

const reasonsOf = (takes: readonly CastTake[]): readonly string[] =>
  [...Map.groupBy(takes, ({ left }) => left ?? 'lost')].map(([why, all]) => `${why} ${all.length}`)

const passesOf = ({
  passes,
  takes,
}: Pick<WholeCasting, 'passes' | 'takes'>): readonly LeftPass[] => {
  const names = new Map(passes.flatMap(({ ideas }) => ideas).map(({ id, name }) => [id, name]))
  const byIdea = Map.groupBy(takes, ({ idea }) => idea)
  return passes.map(({ ideas, ready, gated, lost }) => ({
    made: ready + gated + lost,
    heard: ready,
    ideas: ideas.map(({ id, name, prompt, from }) => {
      const all = byIdea.get(id) ?? []
      return {
        id,
        name,
        from: from === null ? null : (names.get(from) ?? null),
        listed: all.filter(({ isListed }) => isListed).length,
        takes: all.flatMap((take) =>
          take.file === null || take.isListed
            ? []
            : [
                {
                  id: take.id,
                  file: take.file,
                  name: nameOf(name, take),
                  prompt,
                  why: take.left ?? 'not decided yet',
                },
              ],
        ),
        unheard: reasonsOf(all.filter(({ file }) => file === null)),
      }
    }),
  }))
}

export const LeftOut = { passesOf } as const
