// The checks behind a result: what each one looks at, what it found, and its numbers (picture-benchmark.md, "Checks").
import type {
  BenchBox,
  BenchCase,
  BenchMetrics,
  EditMetrics,
  GenerateMetrics,
} from '../../../../../shared/pictureBenchmark/pictureBenchmark'
import {
  LEAST_CLUTTER,
  LEAST_ELEMENTS,
  LEAST_SIDE,
  MOST_DRIFT,
  MOST_LEAKAGE,
} from '../../../../../shared/pictureBenchmark/standing'
import { shareWords } from './pictureWords'

export type Check = {
  readonly id: string
  readonly title: string
  /** Null for a number that is shown and decides nothing. */
  readonly isPassed: boolean | null
  /** What was found, in one sentence. */
  readonly found: string
  /** What it takes to pass. */
  readonly rule: string
  readonly numbers: readonly (readonly [name: string, value: string])[]
  /** Where the pictures zoom to. */
  readonly box: BenchBox | null
}

const BOX_FOUND: Readonly<Record<string, string>> = {
  ok: 'The change sits in the box and fills enough of it.',
  missing: 'Nothing changed in the box.',
  tooSmall: 'The change is too small.',
  clipped: 'The change runs into the edge of what would ship.',
  boxRerendered: 'The whole box was drawn anew, not just the thing in it.',
  spread: 'The change reaches far beyond the box.',
  misplaced: 'The change sits beside the box.',
  editDrifted: 'The whole picture moved.',
}

const boxChecks = (metrics: EditMetrics, boxes: readonly BenchBox[]): readonly Check[] =>
  metrics.boxes.map((measured) => {
    const at = boxes.findIndex(({ id }) => id === measured.boxId)
    const box = boxes[at] ?? null
    return {
      id: measured.boxId,
      title: box === null ? measured.boxId : `${at + 1}. ${box.expect}`,
      isPassed: measured.verdict === 'ok' && measured.placed,
      found: `${BOX_FOUND[measured.verdict] ?? measured.verdict}${measured.placed || measured.verdict === 'misplaced' ? '' : ' It sits beside the box.'}`,
      rule: 'The change has to sit in the box, fill enough of it and stay within it.',
      numbers: [
        ['Strength', measured.changeStrength.toFixed(1)],
        ['Of the box', shareWords(measured.coverage)],
        ['Overlap', measured.iou.toFixed(2)],
      ],
      box,
    }
  })

const editChecks = (metrics: EditMetrics, boxes: readonly BenchBox[]): readonly Check[] => [
  ...boxChecks(metrics, boxes),
  {
    id: 'frame',
    title: 'The rest stays in its place',
    isPassed: metrics.drift <= MOST_DRIFT,
    found:
      metrics.drift <= MOST_DRIFT ? 'The picture stayed where it was.' : 'The whole picture moved.',
    rule: `At most ${shareWords(MOST_DRIFT)} may move: nothing repairs that afterwards.`,
    numbers: [['Moved', shareWords(metrics.drift)]],
    box: null,
  },
  {
    id: 'outside',
    title: 'Changed outside the boxes',
    isPassed: null,
    found:
      metrics.leakage > MOST_LEAKAGE
        ? 'It changed more than it was asked to. That would not ship.'
        : 'Next to nothing changed there.',
    rule: 'Only what is in the boxes ships, so this decides nothing.',
    numbers: [['Changed', shareWords(metrics.leakage)]],
    box: null,
  },
  ...(metrics.textureTell === null
    ? []
    : [
        {
          id: 'grain',
          title: 'Grain',
          isPassed: null,
          found: 'How far the grain in the boxes differs from that around them.',
          rule: 'This decides nothing.',
          numbers: [['Grain', metrics.textureTell.toFixed(2)]] as const,
          box: null,
        },
      ]),
]

const generateChecks = ({
  width,
  height,
  clutter,
  elementCount,
  artefacts,
}: GenerateMetrics): readonly Check[] => {
  const isLarge = Math.min(width, height) >= LEAST_SIDE
  const isCounted = elementCount !== null
  return [
    {
      id: 'busy',
      title: 'Busy enough',
      isPassed: clutter >= LEAST_CLUTTER,
      found: clutter >= LEAST_CLUTTER ? 'There is enough to look at.' : 'The scene is too sparse.',
      rule: `At least ${LEAST_CLUTTER} of the picture is edges.`,
      numbers: [['Edges', clutter.toFixed(2)]],
      box: null,
    },
    {
      id: 'things',
      title: 'Things to see',
      isPassed: isCounted ? elementCount >= LEAST_ELEMENTS : null,
      found: isCounted ? `${elementCount} were counted.` : 'Nobody counted them yet.',
      rule: `At least ${LEAST_ELEMENTS}.`,
      numbers: [],
      box: null,
    },
    {
      id: 'size',
      title: 'Size',
      isPassed: isLarge,
      found: `${width} × ${height} pixels.`,
      rule: `The shorter side is at least ${LEAST_SIDE} pixels.`,
      numbers: [],
      box: null,
    },
    {
      id: 'faults',
      title: 'Faults',
      isPassed: artefacts.length === 0,
      found: artefacts.length === 0 ? 'None were seen.' : `${artefacts.join(', ')}.`,
      rule: 'No garbled letters, melted hands or repeated patches.',
      numbers: [],
      box: null,
    },
  ]
}

export const checksOf = (
  metrics: BenchMetrics | null,
  { boxes }: Pick<BenchCase, 'boxes'>,
): readonly Check[] => {
  if (metrics === null) return []
  return metrics.kind === 'edit' ? editChecks(metrics, boxes) : generateChecks(metrics)
}

/** How many of those that decide anything were passed. */
export const tallyOf = (checks: readonly Check[]) => {
  const deciding = checks.filter(({ isPassed }) => isPassed !== null)
  return { all: deciding.length, passed: deciding.filter(({ isPassed }) => isPassed).length }
}
