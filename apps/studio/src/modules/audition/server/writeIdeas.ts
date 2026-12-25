import type { Context } from 'hono'
import type { Caller, CallerContext } from '../../../server/caller'
import { refuse } from '../../../server/errors'
import type { AskedIdeas, OpenGame, SoundIdea, Take } from '../../../shared/audition/auditionApi'
import { OtherWords } from '../../../shared/audition/otherWords'
import { THIRTY } from '../../../shared/audition/soundChoice'
import { SoundNames } from '../../../shared/audition/soundNames'
import { REFUSAL_STATUS } from '../../../shared/brainstorm/refusals'
import { PlayerUid } from '../../../shared/kernel'
import { AskWords, wordsDependenciesOf } from '../../brainstorm/server/askWords'

/**
 * Ten other ideas for a moment (docs/specs/010-audition/audition.md, Sounds), from the words model Brainstorm asks. Its
 * calls are counted with Brainstorm's, and stop with them before the account's free neurons of the day are spent.
 */

/** Ten ideas of about 45 tokens each, with room; 600 to 1 600. */
const TOKENS_MOST = 1_200

/** So many names of what was made since the thirty go along, so that a long refinement asks no more than a short one. */
const LATEST_NAMES = 60

const namesOf = (takes: readonly Take[]): readonly string[] => [
  ...new Set(takes.map((one) => SoundNames.root(one.name))),
]

/** What the moment has already, by name: the thirty and the latest since, the tries of the same words once. */
const heardOf = (takes: readonly Take[] = []): readonly string[] => {
  const since = namesOf(takes.filter(({ place }) => place >= THIRTY)).slice(-LATEST_NAMES)
  return [...new Set([...namesOf(takes.filter(({ place }) => place < THIRTY)), ...since])]
}

export const writeIdeas = async (
  context: Context<CallerContext>,
  { userId }: Caller,
  { sheet, takes }: Pick<OpenGame, 'sheet' | 'takes'>,
  { moment: id, from, far }: AskedIdeas & { readonly moment: string },
): Promise<readonly SoundIdea[]> => {
  const moment = sheet?.moments.find((one) => one.id === id && one.sound !== undefined)
  if (sheet === null || moment === undefined)
    return refuse(404, 'not_found', 'No such moment with a sound')
  const uid = PlayerUid.parse(userId)
  if (!uid.ok) return refuse(403, 'forbidden', 'No member asks')
  const words = wordsDependenciesOf(context.env)
  const written = await AskWords.ask(
    words,
    uid.value,
    {
      call: 'sounds',
      messages: OtherWords.messages(sheet, moment, {
        from,
        far,
        heard: heardOf(takes[id]),
      }),
      maxTokens: TOKENS_MOST,
      read: OtherWords.read,
      fixed: () => OtherWords.fixed(from),
    },
    await AskWords.admit(words, uid.value),
  )
  if (written.ok) return written.value
  const { code, message } = written.violation
  return refuse(REFUSAL_STATUS[code], 'unavailable', message)
}
