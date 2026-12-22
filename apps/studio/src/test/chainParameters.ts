// The chained mesh model's parameters, most of those migration 0019 seeds (models-and-profiles.md, "Chained mesh
// model"), for tests of the Create workflow.
import {
  ModelParameters,
  OverrideLayers,
  type ParameterDefault,
  type ParameterSchema,
} from '../shared/types/modelParameters'

const steps = (
  key: string,
  group: string,
  level: 'basic' | 'advanced',
  max: number,
  value: number,
) =>
  ({
    key,
    label: 'Steps',
    help: `Sampling steps of the ${group.toLowerCase()}.`,
    level,
    group,
    type: 'number',
    default: value,
    min: 1,
    max,
    step: 1,
    whole: true,
  }) as const

const guidance = (key: string, group: string, value: number) =>
  ({
    key,
    label: 'Guidance',
    help: `How closely the ${group.toLowerCase()} follows the picture.`,
    level: 'advanced',
    group,
    type: 'number',
    default: value,
    min: 0,
    max: 20,
    step: 0.1,
    whole: false,
  }) as const

export const CHAIN_SCHEMA: ParameterSchema = [
  {
    key: 'shape_resolution',
    label: 'Resolution',
    help: 'The grid the shape is made on.',
    level: 'basic',
    group: 'Shape',
    type: 'choice',
    default: 512,
    choices: [512, 1024, 1536],
  },
  steps('shape_steps', 'Shape', 'advanced', 50, 12),
  guidance('shape_guidance', 'Shape', 7.5),
  {
    key: 'refine',
    label: 'Refine',
    help: 'Sharpen the shape before it is textured.',
    level: 'basic',
    group: 'Refine',
    type: 'toggle',
    default: true,
  },
  steps('refine_steps', 'Refine', 'basic', 100, 50),
  guidance('refine_guidance', 'Refine', 5),
  {
    key: 'triangles',
    label: 'Triangles',
    help: 'How many triangles the finished model keeps.',
    level: 'basic',
    group: 'Texture',
    type: 'number',
    default: 40000,
    min: 10000,
    max: 400000,
    step: 10000,
    whole: true,
  },
  {
    key: 'texture_size',
    label: 'Texture size',
    help: 'Pixels per side of the textures.',
    level: 'basic',
    group: 'Texture',
    type: 'choice',
    default: 1024,
    choices: [512, 1024, 2048, 4096],
  },
  steps('texture_steps', 'Texture', 'advanced', 50, 12),
]

/** The chain's parameters with no override set: each current default is the model's own. */
export const CHAIN_PARAMETERS: ReadonlyArray<ParameterDefault> = ModelParameters.defaults(
  CHAIN_SCHEMA,
  OverrideLayers.none,
)
