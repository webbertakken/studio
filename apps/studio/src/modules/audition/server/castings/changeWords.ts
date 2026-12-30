import type { StudioEnv } from '../../../../server/env'
import { refuse } from '../../../../server/errors'
import type { SoundIdea } from '../../../../shared/audition/auditionApi'
import { REFUSAL_STATUS } from '../../../../shared/brainstorm/refusals'
import { CastingMatter } from '../../../../shared/casting/castingMatter'
import { PlayerUid } from '../../../../shared/kernel'
import type { JudgeSubject } from '../../../../shared/types/audioJudge'
import { AskWords, wordsDependenciesOf } from '../../../words/server/askWords'
import { type GameRow, Games } from '../games'

type Asked = {
  readonly subject: JudgeSubject
  readonly moment: string
  readonly from: SoundIdea
  readonly wish: string
}

/**
 * The words of a sound or a song changed by a wish (docs/specs/010-audition/castings.md, Steering). Nothing is made of them yet:
 * old and new stand side by side first.
 */
export const changeWords = async (
  env: StudioEnv,
  userId: string,
  game: GameRow,
  { subject, moment: momentId, from, wish }: Asked,
): Promise<SoundIdea> => {
  const sheet = Games.sheetOf(game)
  const moment = sheet?.moments.find((one) => one.id === momentId)
  const matter =
    !sheet || moment === undefined ? null : CastingMatter.of(subject, { sheet, moment })
  if (matter === null) return refuse(404, 'not_found', 'No such moment with a sound, or with music')
  const uid = PlayerUid.parse(userId)
  if (!uid.ok) return refuse(403, 'forbidden', 'No member asks')
  const written = await AskWords.ask(wordsDependenciesOf(env), uid.value, {
    call: 'casting words',
    about: CastingMatter.about(matter),
    ...CastingMatter.writer(matter).changing(from, wish),
  })
  if (written.ok) return written.value
  const { code, message } = written.violation
  return refuse(REFUSAL_STATUS[code], 'unavailable', message)
}
