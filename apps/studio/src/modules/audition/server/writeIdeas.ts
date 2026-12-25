import type { Context } from 'hono'
import type { Caller, CallerContext } from '../../../server/caller'
import { retryableD1 } from '../../../server/db/withD1Retry'
import { refuse } from '../../../server/errors'
import type { AskedIdeas, OpenGame, SoundIdea } from '../../../shared/audition/auditionApi'
import { OtherWords } from '../../../shared/audition/otherWords'
import { REFUSAL_STATUS } from '../../../shared/brainstorm/refusals'
import { PlayerUid } from '../../../shared/kernel'
import { AskWords, type WordsDependencies } from '../../brainstorm/server/askWords'
import { WordCallRepository } from '../../brainstorm/server/wordCallRepository'
import { wordsModelOf } from '../../brainstorm/server/wordsModel'

/**
 * Ten other ideas for a moment (docs/specs/010-audition/audition.md, Sounds), from the words model Brainstorm asks. Its
 * calls are counted with Brainstorm's, and stop with them before the account's free neurons of the day are spent.
 */

/** Ten ideas of about 45 tokens each, with room; 600 to 1 600. */
const TOKENS_MOST = 1_200

const wordsOf = ({ env }: Context<CallerContext>): WordsDependencies => ({
  model: wordsModelOf(env),
  mode: env.MODE ?? 'production',
  calls: new WordCallRepository(retryableD1(env.STUDIO_DB)),
  now: () => new Date(),
  newId: () => crypto.randomUUID(),
})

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
  const words = wordsOf(context)
  const written = await AskWords.ask(
    words,
    uid.value,
    {
      call: 'sounds',
      messages: OtherWords.messages(sheet, moment, {
        from,
        far,
        heard: (takes[id] ?? []).map((one) => one.name),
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
