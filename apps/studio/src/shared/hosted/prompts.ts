/**
 * What a hosted model is told for one difference (docs/specs/015-studio/hosted-models.md,
 * "Requests"): the same words the model benchmark says (`scripts/ftd-bench/prompts.ts`), for a
 * single box, so production gets what was measured. Pure.
 */

import type { FtdBenchMode } from '../types/ftdBench'

/** A normalised box: edges as shares of the picture, 0 to 1. */
export type HostedBox = {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

const THIRD = 1 / 3
/** BFL's box grid: edges in thousandths of the picture. */
const GRID_UNITS = 1000

/** Where a box sits, in words: "the top left", "the centre", "the bottom middle". */
export const locationWords = (box: HostedBox): string => {
  const x = (box.left + box.right) / 2
  const y = (box.top + box.bottom) / 2
  const row = y < THIRD ? 'top' : y < 2 * THIRD ? 'middle' : 'bottom'
  const column = x < THIRD ? 'left' : x < 2 * THIRD ? 'middle' : 'right'
  if (row === 'middle' && column === 'middle') return 'the centre'
  if (row === 'middle') return `the middle ${column}`
  return `the ${row} ${column}`
}

const KEEP_EVERYTHING_ELSE =
  'Everything else stays exactly as it is: every other object, the background, the colours, ' +
  'the lighting, the framing and the camera viewpoint.'

const withoutTrailingStop = (text: string): string => text.trim().replace(/[.;]+$/, '')

/** A removal's instruction from the region's object name; throws when the region names none. */
export const removalInstruction = (object: string): string => {
  const name = object.trim().replace(/\s+/g, ' ')
  if (name === '') throw new Error('Name the object to remove: a hosted model edits by its name')
  return `remove the ${name}`
}

/** The one instruction prompt for editors that take text and the picture. */
export const instructionPrompt = (instruction: string, box: HostedBox): string =>
  `Make exactly this one change to the picture: ${withoutTrailingStop(instruction)} (in ${locationWords(box)} of the picture). ${KEEP_EVERYTHING_ELSE}`

/** A box on BFL's grid, `[top, left, bottom, right]`. */
export const gridOf = (box: HostedBox): [number, number, number, number] => [
  Math.round(box.top * GRID_UNITS),
  Math.round(box.left * GRID_UNITS),
  Math.round(box.bottom * GRID_UNITS),
  Math.round(box.right * GRID_UNITS),
]

/**
 * The FLUX 3 edit prompt: the lab's rules (`ftd-flux3/editPrompt.ts`) with one box row. A removal
 * names its source box and no target; a change keeps the object in its box.
 */
export const boxRowsPrompt = (mode: FtdBenchMode, instruction: string, box: HostedBox): string => {
  const grid = gridOf(box)
  const desc = withoutTrailingStop(instruction)
  const rows = [
    {
      id: 'difference',
      from: 'ref_image_0',
      src_bbox: grid,
      tgt_bbox: mode === 'removal' ? null : grid,
      desc,
    },
  ]
  return (
    `In <ref_image_0>, make exactly these changes: ${desc}. ` +
    'Change only the named object inside each box; the background, textures and every other object inside each box stay exactly as in <ref_image_0>. ' +
    'Add, remove or recolour nothing that is not named: no extra objects, no other colour changes, nothing duplicated from elsewhere in the picture. ' +
    'A removed object leaves only the surface that was behind or beneath it, continued plainly; nothing beside it is moved, removed, reshaped or redrawn. ' +
    'Where a box names one of several alike objects (one top in a row, one card among cards), change only that one; its neighbours stay exactly as they are. ' +
    'A modified object stays the very same object in the same place, at the same size, colour and material; only its named state or part changes (a drawer opens, a lid comes off, a candle is lit), and nothing around it moves. ' +
    'A recoloured object changes colour completely, edge to edge, keeping its own shading; none of the old colour remains and no shadow is added, removed or left behind. ' +
    `Keep everything else pixel-for-pixel unchanged, preserving the lighting, the framing and the camera viewpoint. ${JSON.stringify(rows)}`
  )
}

/**
 * What a removal reveals, from an instruction's `showing …` / `continuing …` clause. The removed
 * object is never named: a masked inpainter paints what its prompt names.
 */
const revealedSurface = (instruction: string): string =>
  /(?:showing|continuing|leaving) (.+?)(?:[;,.]|$)/.exec(instruction)?.[1]?.trim() ??
  'the plain surface around it'

const FILL_STYLE = 'Same style, lighting, perspective and scale as the surrounding picture'

/** What the masked area shows afterwards, for a masked inpainter. */
export const fillPrompt = (mode: FtdBenchMode, instruction: string): string => {
  const part =
    mode === 'removal'
      ? `${revealedSurface(instruction)}, continued plainly with nothing standing on it`
      : withoutTrailingStop(instruction)
  return `${part}. ${FILL_STYLE}.`
}
