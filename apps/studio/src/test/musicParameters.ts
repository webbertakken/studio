// A music model's parameters as the studio lists them, a few of ACE Music's (migration 0014), for client tests.
import {
  ModelParameters,
  type ModelParameter,
  OverrideLayers,
} from '../shared/types/modelParameters'

const SCHEMA: ReadonlyArray<ModelParameter> = [
  {
    key: 'abc',
    label: 'Write a score first',
    help: 'The model writes the song as ABC notation before its music.',
    level: 'basic',
    group: 'Song',
    type: 'toggle',
    default: true,
  },
  {
    key: 'sampler',
    label: 'Sampler',
    help: 'The audio solver.',
    level: 'advanced',
    group: 'Audio',
    type: 'choice',
    default: 'ab3',
    choices: ['ab3', 'euler', 'euler16', 'euler50'],
  },
  {
    key: 'cfg_scale',
    label: 'Guidance',
    help: 'How closely the audio follows the plan.',
    level: 'advanced',
    group: 'Audio',
    type: 'number',
    default: 1,
    min: 1,
    max: 20,
    step: 0.1,
    whole: false,
  },
  {
    key: 'sampling.plan.temperature',
    label: 'Temperature',
    help: 'Lower plays safer.',
    level: 'advanced',
    group: 'Plan',
    type: 'number',
    default: 1,
    min: 0.05,
    max: 2,
    step: 0.05,
    whole: false,
  },
]

/** ACE Music's parameters with the team's and the caller's own overrides set. */
export const musicParameters = (layers: Partial<OverrideLayers> = {}) =>
  ModelParameters.defaults(SCHEMA, { ...OverrideLayers.none, ...layers })
