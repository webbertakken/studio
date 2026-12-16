// A picture model's parameters as the studio keeps them, a few of the sd-cpp ones (migration 0015), for tests.
import {
  ModelParameters,
  type ModelParameter,
  OverrideLayers,
} from '../shared/types/modelParameters'

export const PICTURE_SCHEMA: ReadonlyArray<ModelParameter> = [
  {
    key: 'steps',
    label: 'Steps',
    help: 'Sampling steps. More can add detail and takes longer; a distilled model wants few.',
    level: 'basic',
    group: 'Picture',
    type: 'number',
    default: 8,
    min: 1,
    max: 150,
    step: 1,
    whole: true,
  },
  {
    key: 'cfg_scale',
    label: 'Guidance',
    help: 'How closely the picture follows the words. A distilled model wants 1.',
    level: 'basic',
    group: 'Picture',
    type: 'number',
    default: 1,
    min: 0,
    max: 30,
    step: 0.1,
    whole: false,
  },
  {
    key: 'sampling_method',
    label: 'Sampler',
    help: 'The method that removes noise at each step.',
    level: 'advanced',
    group: 'Sampling',
    type: 'choice',
    default: null,
    defaultWords: "the model's own",
    choices: ['euler', 'euler_a', 'dpm++2m'],
  },
]

/** The sd-cpp picture parameters with the team's and the caller's own overrides set. */
export const pictureParameters = (layers: Partial<OverrideLayers> = {}) =>
  ModelParameters.defaults(PICTURE_SCHEMA, { ...OverrideLayers.none, ...layers })
