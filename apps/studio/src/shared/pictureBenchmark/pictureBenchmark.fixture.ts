import type { BenchMode } from '../types/bench'
import type {
  BenchCase,
  BenchModel,
  BenchPush,
  BenchResult,
  EditMetrics,
  GenerateMetrics,
} from './pictureBenchmark'

/**
 * An invented benchmark of invented picture models, for "Harbour Lights", a game that does not exist. No number of it was
 * ever measured.
 */

/** The pictures it names: an original, and what a model made of it. */
export type HarbourFiles = {
  readonly original: string
  readonly raw: string
  readonly composite: string
  readonly matched: string
}

const SCENES = [
  'The quay at low tide',
  'The lamp room',
  'Crates on the pier',
  'The net loft',
  'The ferry steps',
  'The chandler’s window',
  'The slipway in fog',
  'The harbour master’s desk',
] as const

export const editMeasures = (told: Partial<EditMetrics> = {}): EditMetrics => ({
  kind: 'edit',
  boxes: [
    { boxId: 'gull', verdict: 'ok', placed: true, changeStrength: 31.4, coverage: 0.62, iou: 0.55 },
  ],
  leakage: 0.01,
  drift: 0.02,
  textureTell: null,
  ...told,
})

export const generateMeasures = (told: Partial<GenerateMetrics> = {}): GenerateMetrics => ({
  kind: 'generate',
  width: 1184,
  height: 880,
  clutter: 0.21,
  elementCount: 42,
  artefacts: [],
  ...told,
})

export const harbourCase = (
  mode: BenchMode,
  files: HarbourFiles,
  at = 0,
  told: Partial<BenchCase> = {},
): BenchCase => {
  const isMade = mode === 'generate'
  return {
    id: `v1-${mode.charAt(0)}0${at + 1}`,
    version: 'v1',
    mode,
    tier: (['easy', 'medium', 'hard'] as const)[at % 3] ?? 'easy',
    baseKind: isMade || at % 2 === 0 ? 'generated' : 'photo',
    title: SCENES[at % SCENES.length] ?? SCENES[0],
    source: 'harbour-lights',
    width: 1184,
    height: 880,
    boxes: isMade
      ? []
      : [
          {
            id: 'gull',
            box: { left: 0.12, top: 0.18, right: 0.34, bottom: 0.46 },
            instruction:
              'the gull on the nearest bollard, and nothing else: the rope, the water behind it and the other gulls stay exactly as they are',
            expect: mode === 'removal' ? 'the gull gone, bollard whole' : 'the gull now a tern',
          },
          {
            id: 'lantern',
            box: { left: 0.6, top: 0.3, right: 0.82, bottom: 0.7 },
            instruction: 'the lantern by the door',
            expect: mode === 'removal' ? 'no lantern, plain wall' : 'the lantern lit',
          },
        ],
    prompt: isMade
      ? `${'A busy harbour at dusk, gulls on every bollard, nets hung to dry between tarred sheds, crates of oranges and coils of rope, '.repeat(4)}seen from the sea wall.`
      : null,
    promptSource: isMade ? { url: 'https://prompts.test/harbour', author: 'A Keeper' } : null,
    sortOrder: at,
    original: isMade ? null : files.original,
    ...told,
  }
}

export const harbourModel = (id: string, told: Partial<BenchModel> = {}): BenchModel => ({
  id,
  label: `${id.charAt(0).toUpperCase()}${id.slice(1)}`,
  provider: 'Harbour Works',
  route: 'hosted',
  modes: ['removal', 'edit', 'generate'],
  licence: 'Harbour Terms (pictures are ours)',
  usage: 'production',
  availability: 'ready',
  priceUsd: 0.024,
  note: 'One picture of two megapixels at most; the price of 1 January.',
  noiseFloor: null,
  sortOrder: 1,
  ...told,
})

export const harbourResult = (
  one: BenchCase,
  modelId: string,
  files: HarbourFiles,
  told: Partial<BenchResult> = {},
): BenchResult => {
  const isMade = one.mode === 'generate'
  return {
    caseId: one.id,
    modelId,
    status: 'ok',
    error: null,
    metrics: isMade
      ? generateMeasures()
      : editMeasures({
          boxes: one.boxes.map(({ id }, at) => ({
            boxId: id,
            verdict: at === 0 ? 'ok' : 'clipped',
            placed: true,
            changeStrength: 31.4,
            coverage: 0.62,
            iou: 0.55,
          })),
        }),
    matchedMetrics: isMade ? null : editMeasures(),
    costUsd: 0.024,
    seconds: 6.4,
    runInfo: { seed: 7 },
    pictures: {
      raw: files.raw,
      composite: isMade ? null : files.composite,
      matched: isMade ? null : files.matched,
    },
    agent: { verdict: 'pass', reason: 'The gull is gone and the bollard is whole' },
    runAt: '2026-12-01T10:00:00.000Z',
    ...told,
  }
}

const REASONS = [
  'The gull is gone and the bollard is whole',
  'A pale smear stays where the lantern hung, the door behind it lost its hinges and the plaster grew a second, narrower window',
] as const

/** Every mode with its cases, four models of which one never ran, and a recommendation each. */
export const harbourPictures = (
  files: HarbourFiles,
  { cases: caseCount = 8 }: { readonly cases?: number } = {},
): BenchPush => {
  const modes: readonly BenchMode[] = ['removal', 'edit', 'generate']
  const cases = modes.flatMap((mode) =>
    Array.from({ length: caseCount }, (_, at) => harbourCase(mode, files, at)),
  )
  const ran = [
    { id: 'petrel', fails: 2 },
    { id: 'gannet', fails: 3 },
    { id: 'cormorant-of-the-outer-skerries', fails: 1 },
  ]
  return {
    cases,
    models: [
      harbourModel('petrel'),
      harbourModel('gannet', {
        route: 'local',
        priceUsd: 0,
        noiseFloor: { p50: 2, p99: 11, threshold: 13, controls: 3 },
      }),
      harbourModel('cormorant-of-the-outer-skerries', {
        label: 'Cormorant of the Outer Skerries 2.5 Large (local, four steps)',
        provider: 'The Skerries Institute for Pictures',
        usage: 'research-only',
      }),
      harbourModel('puffin', { availability: 'needs-key', note: 'No key of its maker yet.' }),
    ],
    results: ran.flatMap(({ id, fails }) =>
      cases.map((one, at) => {
        if (id === 'gannet' && at % caseCount === 1)
          return harbourResult(one, id, files, {
            status: 'failed',
            error: 'Ended: Request Moderated\n{"Reasons":["Protected Content"]}',
            metrics: null,
            matchedMetrics: null,
            pictures: { raw: null, composite: null, matched: null },
            agent: null,
          })
        const isGood = at % fails !== 0
        return harbourResult(one, id, files, {
          agent: { verdict: isGood ? 'pass' : 'fail', reason: REASONS[isGood ? 0 : 1] },
        })
      }),
    ),
    decisions: modes.map((mode) => ({
      mode,
      modelId: 'petrel',
      reasoning:
        '**Petrel.**\n\n- **It passes most:** 4 of 8, at $0.05 a pass.\n- **Gannet is free** but leaves smears.\n  - Worth another look once it takes larger pictures.\n- 8 cases tell large gaps only.',
      decidedAt: '2026-12-02T09:00:00.000Z',
    })),
  }
}
