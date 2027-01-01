/**
 * `benchmark standings --mode <removal|edit|generate>` (docs/specs/009-generation/picture-benchmark.md): how the picture
 * models stand in a mode, those that ran alone, the one that passed most first.
 */
import { Codec, memberOf } from '../../src/shared/kernel'
import { type ComparedModel, comparison } from '../../src/shared/pictureBenchmark/pictureBenchmark'
import { BENCH_MODES } from '../../src/shared/types/bench'
import { table } from '../output'
import { type Command, textFlag, usage } from '../registry'

const MODES = 'removal, edit or generate'

const cellsOf = (
  { id, usage: use, standing: { run, passed, costPerPassUsd, meanSeconds } }: ComparedModel,
  marks: readonly string[],
): readonly string[] => [
  id,
  `${passed} of ${run}`,
  costPerPassUsd === null ? '-' : `$${costPerPassUsd.toFixed(3)}`,
  meanSeconds === null ? '-' : `${meanSeconds.toFixed(1)} s`,
  [...(use === 'production' ? [] : ['research only']), ...marks].join(', '),
]

export const standingsCommand: Command = {
  path: ['benchmark', 'standings'],
  usage: '--mode <removal|edit|generate>',
  summary: 'how the picture models stand: what each passed, its price and its time',
  flags: { mode: MODES },
  run: async (context) => {
    const mode = memberOf(BENCH_MODES, textFlag(context, 'mode'))
    if (mode === null)
      throw usage(`Name the work: ${MODES}`, 'yarn studio benchmark standings --mode removal')
    const shown = comparison.parse(
      await context
        .client()
        .getJson(`/api/v1/generation/picture-benchmark?mode=${mode}`, Codec.unknown),
    )
    const { caseCount, models, chosen, recommended } = shown
    const ran = models
      .filter(({ standing }) => standing.run > 0)
      .toSorted((left, right) => right.standing.passed - left.standing.passed)
    const marksOf = (id: string) => [
      ...(id === chosen?.modelId ? ['at work'] : []),
      ...(id === recommended?.modelId ? ['recommended'] : []),
    ]
    return {
      lines: [
        `${mode}: ${caseCount} cases, ${ran.length} of ${models.length} models ran`,
        ...table([
          ['model', 'passed', 'a pass', 'time', ''],
          ...ran.map((model) => cellsOf(model, marksOf(model.id))),
        ]),
        ...(recommended === null
          ? []
          : [
              `${recommended.modelId} is recommended (${recommended.decidedAt.slice(0, 10)})${recommended.reasoning === null ? '' : `: ${recommended.reasoning}`}`,
            ]),
      ],
      json: { mode, caseCount, chosen, recommended, models },
    }
  },
}
