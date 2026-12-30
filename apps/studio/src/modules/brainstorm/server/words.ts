/**
 * Writing Brainstorming's words (docs/specs/008-brainstorm/brainstorming.md, Words): what each call asks, and the fixed words a local studio writes instead.
 */

import {
  ANGLES_PER_CALL,
  DIRECTIONS_PER_SET,
  IDEAS_PER_DIRECTION,
  PICTURES_PER_LENS,
  TAKES_PER_ANGLE,
  WORDS_MAX_CHARACTERS,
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
import { AskWords, type WordsDependencies, type WordsRefusal } from '../../words/server/askWords'

export type { WordsDependencies, WordsRefusal }

/** The takes of a fixed angle, numbered from one. */
const FIXED_TAKES = inclusiveRange(1, TAKES_PER_ANGLE)

/** Fixed words that quote the query: a local studio's, which nobody is asked for. */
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

/** The longest name of a brainstorm in what is asked, in characters. */
const ABOUT_MOST = 120

export const Words = {
  fixed,

  /** Write a call's words for `uid`, or the refusal that stopped them. */
  write: (
    dependencies: WordsDependencies,
    uid: PlayerUid,
    request: WordsRequest,
    context: WordsContext,
  ): Promise<Result<WordsAnswer, WordsRefusal>> =>
    AskWords.ask(dependencies, uid, {
      call: `brainstorm ${request.call}`,
      about: (context.root ?? context.query).slice(0, ABOUT_MOST),
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt(request, context) },
      ],
      maxCharacters: WORDS_MAX_CHARACTERS[request.call],
      read: (answer) => readWordsAnswer(request, answer),
      fixed: () => fixed(request, context),
    }),
} as const
