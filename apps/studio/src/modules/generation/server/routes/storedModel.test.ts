import { describe, expect, it } from 'vitest'
import type { studioModels } from '../../../../server/db/graphicsSchema'
import type { ModelStaticCheck } from '../../../../shared/registry/views'
import {
  storedModelColumns,
  storedModelInput,
  storedModelView,
  type ModelInput,
} from './storedModel'

type ModelRow = typeof studioModels.$inferSelect

const STATIC_CHECK: ModelStaticCheck = { ok: true, checkedAt: '2026-01-01T00:00:00.000Z' }

const FULL_INPUT: ModelInput = {
  id: 'flux-schnell',
  displayName: 'Flux Schnell',
  kind: 'image',
  engine: 'sd-cpp',
  vramGbEstimate: 12,
  description: 'Fast image model',
  files: [{ role: 'diffusion-model', url: 'https://example.com/flux.gguf', filename: 'flux.gguf' }],
  cliDefaults: { steps: 4 },
  supportedFields: ['prompt', 'width'],
  exposedFields: ['prompt'],
  defaultSettings: { width: 512 },
  parameterSchema: [
    {
      key: 'scheduler',
      label: 'Scheduler',
      help: 'The sigma schedule.',
      level: 'advanced',
      group: 'Sampling',
      type: 'choice',
      default: null,
      choices: ['discrete', 'karras'],
    },
  ],
  enabled: false,
}

/** The row a database holds after a save writes the columns. */
const rowOf = (input: ModelInput): ModelRow => ({
  id: input.id,
  ...storedModelColumns(input, STATIC_CHECK),
  parameterOverridesJson: '{}',
  liveCheckJson: null,
  addedBy: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
})

describe('storedModelColumns', () => {
  it('writes the columns a stored model reads back as the same input', () => {
    expect(storedModelInput(rowOf(FULL_INPUT))).toEqual(FULL_INPUT)
  })

  it('stores the static check the save ran', () => {
    expect(storedModelView(rowOf(FULL_INPUT))?.staticCheck).toEqual(STATIC_CHECK)
  })

  it('fills the column defaults for an input that leaves its optional fields out', () => {
    const minimal: ModelInput = {
      id: 'tiny',
      displayName: 'Tiny',
      kind: 'image',
      engine: 'synthetic',
    }

    expect(storedModelColumns(minimal, STATIC_CHECK)).toEqual({
      displayName: 'Tiny',
      kind: 'image',
      engine: 'synthetic',
      vramGbEstimate: 0,
      description: null,
      filesJson: '[]',
      cliDefaultsJson: '{}',
      supportedFieldsJson: '[]',
      exposedFieldsJson: '[]',
      defaultSettingsJson: '{}',
      parameterSchemaJson: '[]',
      staticCheckJson: JSON.stringify(STATIC_CHECK),
      enabled: 1,
    })
  })
})
