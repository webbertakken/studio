/**
 * Brainstorming's prompts (docs/specs/015-studio/brainstorming.md, Words; blueprint A8): the system
 * prompt and the three calls' user prompts, word for word as the bench of 2026-11-14 measured them,
 * with the brainstorm's root and trail in front so the words stay on its subject, and picture
 * prompts always in English. The picture styles live here too: words appended to every picture.
 */

import type { Lens, PictureStyle } from '../types/brainstorm'
import { ANGLES_PER_CALL } from './limits'

/** The words calls, each answering one JSON object; `angles` is the Gallery's. */
const WORDS_CALLS = ['directions', 'pictures', 'ideas', 'angles'] as const
export type WordsCall = (typeof WORDS_CALLS)[number]

/** What a call is told about where the base query stands. */
export type WordsContext = {
  /** The brainstorm's root query. */
  readonly root: string
  /** The titles from the root to the base query, root first; empty when the base query is the root. */
  readonly trail: ReadonlyArray<string>
  /** The base query's text. */
  readonly query: string
}

/** A call and what it needs beyond the context. */
export type WordsRequest =
  | { readonly call: 'directions' }
  | { readonly call: 'pictures'; readonly lens: Lens }
  | { readonly call: 'ideas'; readonly direction: string }
  /** The Gallery's next angles, told the names of those written before. */
  | { readonly call: 'angles'; readonly taken: ReadonlyArray<string> }

/** The words appended to every picture prompt per style; they never name an absence. */
export const PICTURE_STYLES: Record<PictureStyle, string> = {
  illustration:
    'Flat vector illustration, bold simple shapes, limited warm palette, soft even light, plain backdrop',
  photo: 'Natural photograph, soft daylight, shallow depth of field, realistic detail',
  sketch: 'Loose pencil sketch on cream paper, confident lines, light hatching',
  render3d: 'Clean 3D render, soft studio light, rounded forms, matte materials, plain backdrop',
}

/** How each style is named in the top bar. */
export const PICTURE_STYLE_LABELS: Record<PictureStyle, string> = {
  illustration: 'Illustration',
  photo: 'Photo',
  sketch: 'Sketch',
  render3d: '3D render',
}

/**
 * Quoted words in a picture prompt, with the verb that introduces them ("a sign reading 'Open'"): an
 * image model letters them, so they are dropped (spec, Pictures: Prompts). An apostrophe inside a word
 * is no quote.
 */
const QUOTED_WORDS =
  /(?:\s+(?:that\s+|which\s+)?(?:says|reads|reading|saying|showing|displaying|labell?ed|with\s+the\s+words?))?\s+['"\u2018\u201c][^'"\u2019\u201d]{1,60}['"\u2019\u201d](?=[\s,.;:!?]|$)/gi

/** A picture prompt with any words it would letter dropped. */
const withoutQuotedWords = (prompt: string): string =>
  prompt
    .replace(QUOTED_WORDS, '')
    .replaceAll(/\s+([,.;:!?])/g, '$1')
    .replaceAll(/\s{2,}/g, ' ')

/** A picture's full prompt: the model's prompt without its final full stop, then the style's words. */
export const fullPromptOf = (prompt: string, style: PictureStyle): string =>
  `${withoutQuotedWords(prompt).trim().replace(/\.+$/, '')}. ${PICTURE_STYLES[style]}`

const SYSTEM =
  'You are the engine of a brainstorming canvas. A person explores a problem by following directions. ' +
  'Answer with one JSON object only, exactly in the shape asked, no prose and no code fence. ' +
  'Write in the language of the query. Be concrete and varied.'

/** The system prompt; thinking is turned off for the models that think (`/no_think`). */
export const systemPrompt = (noThink: boolean): string => (noThink ? `${SYSTEM} /no_think` : SYSTEM)

const ENGLISH_PICTURES = 'Write every picture prompt in English.'

/** A picture shows nothing written: an image model paints lettering badly (spec, Pictures: Prompts). */
const NOTHING_WRITTEN =
  'show nothing written: no text, letters, numbers, signs, labels, banners, posters, screens, logos or quoted words; ' +
  'show a thing by its shape and colour instead; no real people'

/** The opening lines every user prompt shares: root and trail when deeper than the root, then the query. */
const opening = (context: WordsContext): string =>
  (context.trail.length > 0
    ? `Root query: ${context.root}\nTrail: ${context.trail.join(' > ')}\n`
    : '') + `Query: ${context.query}\n`

const directionsPrompt = (context: WordsContext) =>
  `${opening(context)}\n` +
  'Give four directions to take this query next:\n' +
  '- one of kind "broaden": widen the context to a neighbouring field or the larger system the query is part of;\n' +
  '- one of kind "stepBack": step out or back: question the premise, or ask what the query is really for;\n' +
  '- two of kind "deepen": two different angles that go deeper: a specific aspect, constraint, audience or mechanism.\n' +
  'Each direction has a "title" of 2 to 5 words and a "query": one sentence of at most 160 characters ' +
  '(a question, a statement, an area or a category) that stands on its own.\n' +
  'Shape: {"directions":[{"kind":"broaden","title":"","query":""},{"kind":"stepBack","title":"","query":""},' +
  '{"kind":"deepen","title":"","query":""},{"kind":"deepen","title":"","query":""}]}'

const picturesPrompt = (context: WordsContext, lens: Lens) =>
  `${opening(context)}\n` +
  'Describe six pictures, each showing one possible solution to the query, each in its own direction. ' +
  (lens === 'wide'
    ? 'Make the six solutions as different in kind from each other as possible.\n'
    : 'Make the six solutions practical and specific: things someone could build or do this month.\n') +
  'Each picture has a "direction" of 2 to 4 words and a "prompt" for an image model: one concrete scene or object, ' +
  `subject first, then setting; 15 to 35 words; describe only what is visible; ${NOTHING_WRITTEN}.\n` +
  `${ENGLISH_PICTURES}\n` +
  'Shape: {"pictures":[{"direction":"","prompt":""}]} with exactly six pictures.'

const ideasPrompt = (context: WordsContext, direction: string) =>
  `${opening(context)}Direction: ${direction}\n\n` +
  'Give three ideas that answer the direction. Each idea has a "title" of 2 to 6 words, a "body" of two or three ' +
  'sentences that say what it is and why it could work, and a "picture": a prompt for an image model showing the idea ' +
  `as one concrete scene or object, 15 to 35 words, only what is visible; ${NOTHING_WRITTEN}.\n` +
  `${ENGLISH_PICTURES}\n` +
  'Shape: {"ideas":[{"title":"","body":"","picture":""}]} with exactly three ideas.'

const anglesPrompt = (context: WordsContext, taken: ReadonlyArray<string>) =>
  `${opening(context)}\n` +
  `Give ${ANGLES_PER_CALL} angles: ${ANGLES_PER_CALL} distinct ways to answer the query, each different from the others in kind, ` +
  'not only in look; no two share a name or an idea.\n' +
  'Each angle has a "name" of 2 to 4 words and "prompts": two picture prompts for an image model, two different ' +
  'concrete scenes of the angle, each subject first, then setting; 15 to 35 words; describe only what is visible; ' +
  `${NOTHING_WRITTEN}.\n` +
  `${ENGLISH_PICTURES}\n` +
  `Shape: {"angles":[{"name":"","prompts":["",""]}]} with exactly ${ANGLES_PER_CALL} angles.` +
  (taken.length > 0
    ? `\nThese ${taken.length} angles are taken already; every angle you give is new, unlike all of them in name and idea:\n` +
      taken.map((name, index) => `${index + 1}. ${name}`).join('\n')
    : '') +
  `\nAnswer with all ${ANGLES_PER_CALL} new angles in one JSON object.`

/** The user prompt of a call. */
export const userPrompt = (request: WordsRequest, context: WordsContext): string => {
  if (request.call === 'directions') return directionsPrompt(context)
  if (request.call === 'pictures') return picturesPrompt(context, request.lens)
  if (request.call === 'angles') return anglesPrompt(context, request.taken)
  return ideasPrompt(context, request.direction)
}
