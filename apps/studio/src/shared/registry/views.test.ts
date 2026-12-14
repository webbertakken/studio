import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../test/telemetrySink'
import {
  decodeGameSettingView,
  decodeGameSettingsAnswer,
  decodeHuggingFaceModelAnswer,
  decodeModelInUse,
  decodeModelsAnswer,
  decodeModelView,
  decodeProfilesAnswer,
  decodeProfileView,
  decodeVerificationAnswer,
} from './views'

const MODEL = {
  id: 'flux1-dev',
  displayName: 'Flux.1 [dev]',
  kind: 'image',
  engine: 'sd-cpp',
  vramGbEstimate: 12,
  description: null,
  files: [{ role: 'diffusion-model', url: 'https://hf.co/flux.gguf', filename: 'flux.gguf' }],
  cliDefaults: { cfgScale: 1, steps: 28, width: 1024, height: 1024 },
  supportedFields: ['prompt'],
  exposedFields: ['prompt'],
  defaultSettings: {},
  parameterSchema: [],
  staticCheck: {
    ok: false,
    checkedAt: '2026-01-01T00:00:00Z',
    fileSizes: { 'flux.gguf': null },
    error: 'HEAD https://hf.co/flux.gguf (role=diffusion-model) failed',
  },
  liveCheck: { ok: true, ranAt: '2026-01-02T00:00:00Z', sampleAssetKey: 'verify/flux.png' },
  enabled: true,
  addedBy: 'Webber',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
}

const PROFILE = {
  id: 'portrait',
  displayName: 'Portrait',
  kind: 'image',
  requiredFields: ['prompt'],
  inputs: {},
  outputs: { format: 'png' },
  settings: { steps: 20 },
  defaultModelId: null,
  enabled: true,
  compatibleModelIds: ['flux1-dev'],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
}

const SETTING = {
  gameId: 'bonaken',
  profileKey: 'card-art',
  profileId: 'portrait',
  modelId: 'flux1-dev',
  overrides: { steps: 12 },
  updatedAt: '2026-01-01T00:00:00Z',
}

let sink: TelemetrySinkHandle
beforeEach(() => {
  sink = installTelemetrySink()
})
afterEach(() => {
  sink.uninstall()
})

const violationOf = (result: { ok: boolean; violation?: unknown }) =>
  result.ok ? undefined : result.violation

describe('decodeModelView', () => {
  it('reads a model as the registry answers it', () => {
    expect(decodeModelView(MODEL)).toEqual({ ok: true, value: MODEL })
  })

  it('reads a model never checked', () => {
    const unchecked = { ...MODEL, staticCheck: null, liveCheck: null }
    expect(decodeModelView(unchecked)).toEqual({ ok: true, value: unchecked })
  })

  it('refuses a misshapen static check by its path', () => {
    const result = decodeModelView({ ...MODEL, staticCheck: { ok: true, ranAt: 'then' } })
    expect(violationOf(result)).toEqual({
      message: 'Expected string, got undefined',
      path: 'staticCheck.checkedAt',
    })
  })

  it('refuses a newer kind, flagged as unknown', () => {
    const result = decodeModelView({ ...MODEL, kind: 'hologram' })
    expect(violationOf(result)).toMatchObject({ path: 'kind', unknownMember: true })
  })
})

describe('decodeModelsAnswer', () => {
  it('reads the registry', () => {
    expect(decodeModelsAnswer({ models: [MODEL] })).toEqual({
      ok: true,
      value: { models: [MODEL] },
    })
  })

  it('drops a model of a newer kind or engine, logged once', () => {
    const answer = {
      models: [{ ...MODEL, id: 'holo', kind: 'hologram' }, MODEL, { ...MODEL, engine: 'mlx' }],
    }
    expect(decodeModelsAnswer(answer)).toEqual({ ok: true, value: { models: [MODEL] } })
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'codec',
      fieldsContaining: { what: 'studio model', path: '[0].kind', outcome: 'dropped' },
    })
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'codec',
      fieldsContaining: { what: 'studio model', path: '[2].engine', outcome: 'dropped' },
    })
  })

  it('drops a model holding a file of a newer role', () => {
    const newer = { ...MODEL, files: [{ role: 'controlnet', url: 'u', filename: 'f' }] }
    expect(decodeModelsAnswer({ models: [newer] })).toEqual({ ok: true, value: { models: [] } })
  })

  it('refuses a malformed model by its path', () => {
    const result = decodeModelsAnswer({ models: [{ ...MODEL, enabled: 1 }] })
    expect(violationOf(result)).toEqual({
      message: 'Expected boolean, got number',
      path: 'models[0].enabled',
    })
  })
})

describe('the other model answers', () => {
  it('reads the model a Hugging Face link added', () => {
    const answer = { model: MODEL, staticCheck: MODEL.staticCheck }
    expect(decodeHuggingFaceModelAnswer(answer)).toEqual({ ok: true, value: answer })
  })

  it('reads the queued verification job', () => {
    expect(decodeVerificationAnswer({ verificationJobId: 'verify-flux1-dev-1' })).toEqual({
      ok: true,
      value: { verificationJobId: 'verify-flux1-dev-1' },
    })
  })

  it('reads the profiles and bindings a model in use is held by', () => {
    const refusal = { error: 'model is bound by one or more profiles', referencedBy: ['profile:x'] }
    expect(decodeModelInUse(refusal)).toEqual({ ok: true, value: { referencedBy: ['profile:x'] } })
  })

  it('refuses a refusal naming no holders', () => {
    expect(violationOf(decodeModelInUse({ error: 'model not found' }))).toEqual({
      message: 'Expected array, got undefined',
      path: 'referencedBy',
    })
  })
})

describe('decodeProfileView', () => {
  it('reads a profile with the models it fits', () => {
    expect(decodeProfileView(PROFILE)).toEqual({ ok: true, value: PROFILE })
  })

  it('refuses a profile without its compatible models', () => {
    const { compatibleModelIds, ...rest } = PROFILE
    expect(compatibleModelIds).toHaveLength(1)
    expect(violationOf(decodeProfileView(rest))).toEqual({
      message: 'Expected array, got undefined',
      path: 'compatibleModelIds',
    })
  })
})

describe('decodeProfilesAnswer', () => {
  it('drops a profile of a newer kind, logged once', () => {
    const answer = { profiles: [PROFILE, { ...PROFILE, id: 'holo', kind: 'hologram' }] }
    expect(decodeProfilesAnswer(answer)).toEqual({ ok: true, value: { profiles: [PROFILE] } })
    sink.expectTelemetry({
      channel: 'degraded',
      scope: 'codec',
      fieldsContaining: { what: 'studio profile', path: '[1].kind', outcome: 'dropped' },
    })
  })
})

describe('decodeGameSettingView', () => {
  it('reads a binding', () => {
    expect(decodeGameSettingView(SETTING)).toEqual({ ok: true, value: SETTING })
  })

  it('reads a binding that keeps the profile model', () => {
    const unbound = { ...SETTING, modelId: null }
    expect(decodeGameSettingView(unbound)).toEqual({ ok: true, value: unbound })
  })

  it('refuses a binding with misshapen overrides by its path', () => {
    expect(
      violationOf(decodeGameSettingsAnswer({ settings: [{ ...SETTING, overrides: [] }] })),
    ).toEqual({ message: 'Expected object, got array', path: 'settings[0].overrides' })
  })
})
