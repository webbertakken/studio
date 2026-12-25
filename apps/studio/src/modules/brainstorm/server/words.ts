/**
 * Writing Brainstorming's words (docs/specs/008-brainstorm/brainstorming.md, Words): what each call asks of the words
 * model, and the fixed words a local studio writes instead.
 */

import {
  ANGLES_PER_CALL,
  DIRECTIONS_PER_SET,
  IDEAS_PER_DIRECTION,
  PICTURES_PER_LENS,
  TAKES_PER_ANGLE,
  WORDS_MAX_TOKENS,
} from '../../../shared/brainstorm/limits'
import {
  SYSTEM_PROMPT,
  userPrompt,
  type WordsContext,
  type WordsRequest,
} from '../../../shared/brainstorm/prompts'
import { readWordsAnswer, type WordsAnswer } from '../../../shared/brainstorm/wordsAnswer'
import { inclusiveRange, type PlayerUid, type Result } from '../../../shared/kernel'
import { DIRECTION_ORDER } from '../../../shared/types/brainstorm'
import {
  AskWords,
  type WordsAdmission,
  type WordsDependencies,
  type WordsRefusal,
} from './askWords'

export type { WordsAdmission, WordsDependencies, WordsRefusal }

/** The takes of a fixed angle, numbered from one. */
const FIXED_TAKES = inclusiveRange(1, TAKES_PER_ANGLE)

/** Fixed words that quote the query: a local studio's, which spend no budget and call nothing. */
const fixed = (request: WordsRequest, context: WordsContext): WordsAnswer => {
  const query = context.query
  if (request.call === 'directions') {
    const titles = ['Wider', 'Step back', 'Deeper', 'Closer']
    return {
      call: 'directions',
      directions: DIRECTION_ORDER.slice(0, DIRECTIONS_PER_SET).map((kind, index) => ({
        kind,
        title: `${titles[index] ?? 'Next'}: ${query}`.slice(0, 60),
        query: `${titles[index] ?? 'Next'} view of: ${query}`.slice(0, 200),
      })),
    }
  }
  if (request.call === 'angles')
    return {
      call: 'angles',
      angles: Array.from({ length: ANGLES_PER_CALL }, (_, index) => {
        const name = `Way ${request.taken.length + index + 1}`
        return {
          name,
          prompts: FIXED_TAKES.map((take) =>
            `A simple scene, take ${take} of ${name}, answering: ${query}`.slice(0, 400),
          ),
        }
      }),
    }
  if (request.call === 'pictures')
    return {
      call: 'pictures',
      pictures: Array.from({ length: PICTURES_PER_LENS }, (_, index) => ({
        direction: `${request.lens === 'wide' ? 'Wide' : 'Deep'} way ${index + 1}`,
        prompt: `A simple scene, solution ${index + 1} to: ${query}`.slice(0, 400),
      })),
    }
  return {
    call: 'ideas',
    ideas: Array.from({ length: IDEAS_PER_DIRECTION }, (_, index) => ({
      title: `Idea ${index + 1}`,
      body: `An idea for ${request.direction}. It answers: ${query}.`.slice(0, 600),
      picture: `A simple scene showing idea ${index + 1}`,
    })),
  }
}

export const Words = {
  fixed,

  admit: AskWords.admit,

  /**
   * Write a call's words for `uid`, or the refusal that stopped them. `admission` is what
   * `Words.admit` answered, read while the part was being claimed.
   */
  write: (
    dependencies: WordsDependencies,
    uid: PlayerUid,
    request: WordsRequest,
    context: WordsContext,
    admission: WordsAdmission,
  ): Promise<Result<WordsAnswer, WordsRefusal>> =>
    AskWords.ask(
      dependencies,
      uid,
      {
        call: request.call,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt(request, context) },
        ],
        maxTokens: WORDS_MAX_TOKENS[request.call],
        read: (answer) => readWordsAnswer(request, answer),
        fixed: () => fixed(request, context),
      },
      admission,
    ),
} as const
