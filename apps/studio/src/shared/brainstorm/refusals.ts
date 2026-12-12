/**
 * Brainstorming's named refusals (docs/specs/015-studio/brainstorming.md, States and errors): the
 * status each answers with and the sentence it says, shared by the Worker, the page and the CLI.
 */
import type { BrainstormRefusalCode } from '../types/brainstorm'
import {
  MAX_BRAINSTORMS,
  MAX_QUERIES,
  MAX_QUEUED_PICTURES,
  QUERY_MAX,
  QUERY_MIN,
  WORD_CALLS_PER_MINUTE,
} from './limits'

export const REFUSAL_STATUS: Record<BrainstormRefusalCode, 400 | 409 | 429 | 502 | 503> = {
  invalidQuery: 400,
  brainstormLimit: 409,
  queryLimit: 409,
  pictureLimit: 409,
  noPictureModel: 409,
  partNotReady: 409,
  wordsBudgetSpent: 429,
  wordsTooFast: 429,
  wordsUnreadable: 502,
  wordsNotConfigured: 503,
}

/** The sentence of each refusal, as the page shows it in place. */
export const REFUSAL_SENTENCES: Record<BrainstormRefusalCode, string> = {
  invalidQuery: `A query is ${QUERY_MIN} to ${QUERY_MAX} characters.`,
  brainstormLimit: `You keep ${MAX_BRAINSTORMS} brainstorms, the most one operator may; delete one to start another.`,
  queryLimit: `This brainstorm holds ${MAX_QUERIES} queries, the most one may hold.`,
  pictureLimit: `${MAX_QUEUED_PICTURES} of your pictures are waiting; ask for more once some land.`,
  noPictureModel: 'No picture model is enabled.',
  partNotReady: 'This part is not written yet.',
  wordsBudgetSpent: `Today's words are used up; they return at midnight UTC.`,
  wordsTooFast: `More than ${WORD_CALLS_PER_MINUTE} words calls in a minute; try again in a moment.`,
  wordsUnreadable: 'The words could not be read; try again.',
  wordsNotConfigured: 'Workers AI is not configured on this studio.',
}

/** The budget notice of the top bar (spec, States and errors). */
export const BUDGET_SPENT_NOTICE = "Today's words are used up; they return at midnight UTC"
