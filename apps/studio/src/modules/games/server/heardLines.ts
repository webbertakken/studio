// A game's sounds and music as rows beside its other lines (docs/specs/011-games/games.md, Sounds).
import { HEARD_LINES, type Item, type Result, type ShownLine } from '../../../shared/games/gamesApi'
import type { DoneLately, DoneMoment } from '../../audition/server/doneLately'

const STOPS: ShownLine['stops'] = [
  { id: 'moment', name: 'The moment' },
  { id: 'takes', name: 'Takes' },
  { id: 'chosen', name: 'Chosen' },
  { id: 'taken', name: 'Taken by the game' },
]

const NAMES = { sound: 'Sounds', music: 'Music' } as const

const cut = (words: string, most: number): string =>
  words.length > most ? `${words.slice(0, most - 1).trimEnd()}…` : words

const takesOf = ({ made, running }: DoneMoment): readonly Result[] =>
  made === 0 && !running
    ? []
    : [
        {
          stop: 'takes',
          words: made === 0 ? 'None yet' : `${made} ${made === 1 ? 'take' : 'takes'}`,
          ...(running && {
            now: { says: cut(running.says, 80), since: running.since.toISOString() },
          }),
        },
      ]

const chosenOf = ({ choice }: DoneMoment): readonly Result[] =>
  !choice || choice.names.length === 0
    ? []
    : [
        {
          stop: 'chosen',
          words: cut(choice.names.join(', '), 200),
          at: choice.at.toISOString(),
          ...(!choice.settled && { note: 'not settled yet' }),
        },
      ]

/** The row of one moment: what is heard there, what was made for it, what was chosen, and whether the game has it. */
const itemOf = (line: string, moment: DoneMoment): Item => {
  const { id, name, when, picture, at, takenAt } = moment
  return {
    id,
    line,
    name: cut(name, 120),
    at: at.toISOString(),
    said: [],
    results: [
      picture
        ? { stop: 'moment', pictures: [{ file: picture.file, alt: cut(picture.alt, 200) }] }
        : { stop: 'moment', words: cut(when, 200) },
      ...takesOf(moment),
      ...chosenOf(moment),
      ...(takenAt ? [{ stop: 'taken', words: 'The game has it', at: takenAt.toISOString() }] : []),
    ],
  }
}

/** The lines of a sheet's sounds and of its music; one that nothing was done for is left out. */
export const heardLines = (
  game: string,
  done: Awaited<ReturnType<typeof DoneLately.of>>,
): readonly ShownLine[] =>
  HEARD_LINES.flatMap((line) =>
    done[line].moments.length === 0
      ? []
      : [
          {
            id: line,
            name: NAMES[line],
            stops: STOPS,
            items: done[line].moments.map((moment) => itemOf(line, moment)),
            more: done[line].more,
            plays: null,
            asks: null,
            audition: game,
          },
        ],
  )
