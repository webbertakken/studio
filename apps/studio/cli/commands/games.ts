/**
 * `yarn studio games feedback` (docs/specs/011-games/games.md, Pending feedback): what people said of a game's work and
 * no agent has answered yet, read as a person's agent, or with the key of a house.
 */
import { readFile } from 'node:fs/promises'
import { feedback as answer, type Feedback } from '../../src/shared/games/gamesApi'
import { staticToken } from '../client/agentSession'
import { StudioClient, StudioError } from '../client/index'
import { when } from '../output'
import { type Command, type CommandContext, textFlag } from '../registry'
import { by } from './auditionShared'

const PENDING = '/api/v1/games/feedback'

type Pending = Feedback['houses'][number]['words'][number]

const keyIn = async (path: string): Promise<string> => {
  try {
    return (await readFile(path, 'utf8')).trim()
  } catch (error) {
    throw new StudioError(
      'usage',
      `The key's file could not be read (${String(error)}); nothing was sent`,
      {
        fix: 'yarn studio games feedback --key <file>',
      },
    )
  }
}

const clientOf = async (context: CommandContext): Promise<StudioClient> => {
  const path = textFlag(context, 'key')
  return path === null
    ? context.client()
    : new StudioClient(context.studio, staticToken(await keyIn(path)), context.fetchImpl)
}

const wrongIn = (word: Pending): readonly string[] =>
  (word.played?.wrong ?? []).map(
    ([side, x, y]) => `looked wrong in the ${side === 0 ? 'first' : 'second'} at ${x},${y} %`,
  )

const linesOf = (word: Pending): readonly string[] => {
  const where = [word.game.slug, word.line, word.item, word.stop, word.place].filter(Boolean)
  const said = [word.rating, word.words, ...wrongIn(word)].filter(Boolean)
  const reach = word.reach === 'line' ? ', for all from now on' : ''
  const held = word.heldBy === null ? 'nobody has it' : `${word.heldBy} has it`
  return [
    `  ${where.join('/')}  ${when(word.at)}  ${word.kind}${reach}, by ${word.by}; ${held}`,
    `    ${said.join('; ')}`,
  ]
}

const pending: Command = {
  path: ['games', 'feedback'],
  usage: '[<house>]',
  summary: 'what people said of the games and no agent has answered yet, the oldest first',
  flags: { key: "a file with a house's key; without it as the agent that is signed in" },
  run: async (context) => {
    const { houses } = await (await clientOf(context)).getJson(PENDING, by(answer))
    const asked = context.operands[0]?.toLowerCase()
    const shown = houses.filter(({ name }) => asked === undefined || name.toLowerCase() === asked)
    return {
      lines:
        shown.length === 0
          ? ['Nothing is pending']
          : shown.flatMap(({ name, words }) => [
              `${name}: ${words.length} pending`,
              ...words.flatMap(linesOf),
            ]),
      json: { houses: shown },
    }
  },
}

export const gamesCommands: ReadonlyArray<Command> = [pending]
