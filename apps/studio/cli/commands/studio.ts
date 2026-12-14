/**
 * Studio-wide reads: `models list`.
 */

import { Codec } from '../../src/shared/kernel'
import { table } from '../output'
import { textFlag, type Command } from '../registry'

/** `GET /api/v1/generation/models`: the registry, each model by the columns `models list` shows. */
const MODEL_ROWS = Codec.object({
  models: Codec.array(
    Codec.object({
      id: Codec.string,
      displayName: Codec.string,
      kind: Codec.string,
      engine: Codec.string,
      vramGbEstimate: Codec.number,
      enabled: Codec.boolean,
    }),
  ),
})

export const studioCommands: ReadonlyArray<Command> = [
  {
    path: ['models', 'list'],
    usage: '[--kind <image|music|...>]',
    summary: 'the model registry: id, kind, engine, VRAM, enabled',
    flags: { kind: 'only models of this kind' },
    run: async (context) => {
      const kind = textFlag(context, 'kind')
      const { models } = await context
        .client()
        .getJson(
          `/api/v1/generation/models${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`,
          MODEL_ROWS,
        )
      return {
        lines:
          models.length > 0
            ? table(
                models.map((model) => [
                  model.id,
                  model.kind,
                  model.engine,
                  `${model.vramGbEstimate} GB`,
                  model.enabled ? 'enabled' : 'disabled',
                ]),
              )
            : ['No models.'],
        json: { models },
      }
    },
  },
]
