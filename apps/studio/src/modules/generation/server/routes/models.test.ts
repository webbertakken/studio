/**
 * Contract + validation tests for the operator-managed model
 * registry routes.  Uses an in-memory drizzle/sqlite database so the
 * round-trip exercises real SQL + the schema's JSON columns.
 */

import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { Hono } from 'hono'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  graphicsJobs,
  studioModels,
  studioTaskProfiles,
} from '../../../../server/db/graphicsSchema'
import { decodedBody } from '../../../../shared/kernel'
import { aPlayerUid, stringMatching } from '../../../../shared/kernel/testing'
import {
  decodeHuggingFaceModelAnswer,
  decodeModelInUse,
  decodeModelsAnswer,
  decodeModelView,
  decodeVerificationAnswer,
} from '../../../../shared/registry/views'
import type { GraphicsApp } from '../types'
import { modelsRoutes } from './models'
import { makeStudioTestDatabase } from './test/registryTestDatabase'

type DB = ReturnType<typeof drizzle>

/** Wrap node:sqlite as the smallest D1Database surface drizzle actually uses. */
function makeD1Stub(sqlite: DatabaseSync): D1Database {
  function runStatement(
    prepared: ReturnType<DatabaseSync['prepare']>,
    method: 'run' | 'all' | 'first' | 'raw',
    params: unknown[],
  ) {
    if (method === 'run') {
      const info = prepared.run(...(params as never[]))
      return {
        success: true,
        meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
      }
    }
    if (method === 'first') {
      return prepared.get(...(params as never[])) ?? null
    }
    if (method === 'all') {
      const rows = prepared.all(...(params as never[])) as Record<string, unknown>[]
      return { results: rows, success: true, meta: { changes: rows.length, last_row_id: 0 } }
    }
    // raw
    const rows = prepared.all(...(params as never[])) as Record<string, unknown>[]
    return rows.map((r) => Object.values(r))
  }

  function statement(sql: string): D1PreparedStatement {
    const params: unknown[] = []
    const self: D1PreparedStatement = {
      bind(...args: unknown[]) {
        params.push(...args)
        return self
      },
      first: async (_col?: string) => runStatement(sqlite.prepare(sql), 'first', params),
      run: async () => runStatement(sqlite.prepare(sql), 'run', params) as never,
      all: async () =>
        runStatement(sqlite.prepare(sql), 'all', params) as {
          results: unknown[]
          success: boolean
          meta: unknown
        },
      raw: async () => runStatement(sqlite.prepare(sql), 'raw', params),
    } as unknown as D1PreparedStatement
    return self
  }

  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: D1PreparedStatement[]) => {
      const results: unknown[] = []
      for (const s of statements) results.push(await s.run())
      return results as D1Result[]
    },
    dump: async () => new ArrayBuffer(0),
    exec: async (sql: string) => {
      sqlite.exec(sql)
      return { count: 0, duration: 0 }
    },
  } as unknown as D1Database
}

function makeDatabase(): DB {
  const sqlite = new DatabaseSync(':memory:')
  // Inline the relevant DDL for studioModels so the tests don't need
  // to load the wrangler migration runner.  Matches 0016_model_registry.sql.
  sqlite.exec(`
    CREATE TABLE studioModels (
      id                  TEXT PRIMARY KEY,
      displayName         TEXT NOT NULL,
      kind                TEXT NOT NULL,
      engine              TEXT NOT NULL,
      vramGbEstimate      REAL NOT NULL DEFAULT 0,
      description         TEXT,
      filesJson           TEXT NOT NULL DEFAULT '[]',
      cliDefaultsJson     TEXT NOT NULL DEFAULT '{}',
      supportedFieldsJson TEXT NOT NULL DEFAULT '[]',
      exposedFieldsJson   TEXT NOT NULL DEFAULT '[]',
      defaultSettingsJson TEXT NOT NULL DEFAULT '{}',
      parameterSchemaJson TEXT NOT NULL DEFAULT '[]',
      parameterOverridesJson TEXT NOT NULL DEFAULT '{}',
      staticCheckJson     TEXT,
      liveCheckJson       TEXT,
      enabled             INTEGER NOT NULL DEFAULT 1,
      addedBy             TEXT,
      createdAt           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updatedAt           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE TABLE graphicsJobs (
      id             TEXT NOT NULL,
      gameId         TEXT NOT NULL,
      status         TEXT NOT NULL DEFAULT 'pending',
      generatedAt    TEXT,
      model          TEXT,
      vramGbEstimate REAL NOT NULL DEFAULT 0,
      attempts       INTEGER NOT NULL DEFAULT 0,
      lastError      TEXT,
      updatedAt      TEXT,
      prompt         TEXT,
      generationMeta TEXT,
      claimedBy      TEXT,
      claimedAt      TEXT,
      startedAt      TEXT,
      completedAt    TEXT,
      lastWorkerId   TEXT,
      kind           TEXT NOT NULL DEFAULT 'image',
      task           TEXT,
      resultJson     TEXT,
      resultExt      TEXT,
      modelSource    TEXT,
      profileKey     TEXT NOT NULL DEFAULT 'default',
      resolvedAt     TEXT,
      resolvedBy     TEXT,
      resolution     TEXT,
      PRIMARY KEY (gameId, id)
    );
  `)
  return drizzle(makeD1Stub(sqlite))
}

function makeApp(database: DB) {
  const app = new Hono<GraphicsApp>()
    .use('*', async (c, next) => {
      c.set('database', database as never)
      c.set('role', 'owner')
      c.set('actor', {
        kind: 'agent',
        uid: aPlayerUid('webber'),
        label: 'agent-cli (on behalf of 7d3e91ab)',
        tokenId: 't-1',
      })
      await next()
    })
    .route('/', modelsRoutes)
  app.onError((err, c) => {
    // Surface the underlying error so the test failure is debuggable.
    return c.json({ error: err.message }, 500)
  })
  return app
}

const VALID_SD_CPP_MODEL = {
  id: 'flux1-dev',
  displayName: 'Flux.1 [dev]',
  kind: 'image',
  engine: 'sd-cpp',
  vramGbEstimate: 12,
  description: 'High-quality t2i flux variant',
  files: [
    {
      role: 'diffusion-model',
      url: 'https://example.invalid/flux1-dev/diffusion.gguf',
      filename: 'flux1-dev-Q4_K_M.gguf',
      approxBytes: 6_800_000_000,
    },
  ],
  cliDefaults: { cfgScale: 1.0, steps: 28, width: 1024, height: 1024 },
  supportedFields: [
    'prompt',
    'negativePrompt',
    'cfgScale',
    'steps',
    'samplingMethod',
    'seed',
    'widthHeight',
    'ext',
  ],
  exposedFields: ['prompt', 'negativePrompt', 'cfgScale', 'steps'],
} as const

const VALID_MESH_MODEL = {
  id: 'pixal3d',
  displayName: 'Pixal3D',
  kind: 'mesh',
  engine: 'torch',
  vramGbEstimate: 18,
  files: [],
  cliDefaults: {
    cfgScale: 7.5,
    steps: 12,
    width: 1024,
    height: 1024,
    pipeline: 'pixal3d',
    maxVramGib: 16.5,
    lowVram: true,
  },
  supportedFields: ['image', 'seed'],
  exposedFields: ['image', 'seed'],
} as const

const createdView = async (app: ReturnType<typeof makeApp>, body: unknown) => {
  const response = await app.request('/models', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  expect(response.status).toBe(201)
  return response.json<{ staticCheck: { ok: boolean; error?: string } }>()
}

beforeEach(() => {
  // Mock fetch so the static check's HEAD probes return ok without
  // hitting the network.  Specific test cases override this.
  global.fetch = vi.fn<typeof fetch>(
    async () => new Response(null, { status: 200, headers: { 'content-length': '12345' } }),
  )
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('POST /models', () => {
  it('creates a model + runs the static check + returns the row', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    expect(response.status).toBe(201)
    const view = await response.json<Record<string, unknown>>()
    expect(view.id).toBe('flux1-dev')
    expect(view.kind).toBe('image')
    expect(view.engine).toBe('sd-cpp')
    expect(view.enabled).toBe(true)
    expect(view.addedBy).toBe('agent-cli (on behalf of 7d3e91ab)')
    const staticCheck = view.staticCheck as { ok: boolean; fileSizes?: Record<string, number> }
    expect(staticCheck.ok).toBe(true)
    expect(staticCheck.fileSizes).toEqual({ 'flux1-dev-Q4_K_M.gguf': 12345 })
  })

  it('rejects exposedFields that are not in supportedFields', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...VALID_SD_CPP_MODEL,
        exposedFields: ['prompt', 'denoise'],
      }),
    })
    expect(response.status).toBe(400)
    const body = await response.json<{ errors: { field: string; reason: string }[] }>()
    expect(body.errors.some((e) => e.field === 'exposedFields')).toBe(true)
  })

  it('rejects unknown capability slugs for the given kind', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...VALID_SD_CPP_MODEL,
        supportedFields: ['prompt', 'wibble'],
        exposedFields: ['prompt'],
      }),
    })
    expect(response.status).toBe(400)
  })

  // models-and-profiles.md, "Language models": text-only LLMs are forbidden in the studio for now.
  const LLM_MODEL = {
    id: 'vision',
    displayName: 'Vision',
    kind: 'llm',
    engine: 'llama-cpp',
    vramGbEstimate: 8,
    files: [{ role: 'model', url: 'https://huggingface.co/x/y.gguf', filename: 'y.gguf' }],
    cliDefaults: { contextSize: 16384 },
  }

  it('refuses a language model that reads no images', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...LLM_MODEL,
        supportedFields: ['messages'],
        exposedFields: ['messages'],
      }),
    })
    expect(response.status).toBe(400)
    const body = await response.json<{ errors: { field: string; reason: string }[] }>()
    expect(body.errors).toContainEqual({
      field: 'supportedFields',
      reason:
        'text_llm_forbidden: a language model must read images (capability images); text-only language models are forbidden in the studio for now',
    })
  })

  it('accepts a vision-language model', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...LLM_MODEL,
        supportedFields: ['messages', 'images'],
        exposedFields: ['messages', 'images'],
      }),
    })
    expect(response.status).toBe(201)
  })

  it('rejects an unknown engine', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_SD_CPP_MODEL, engine: 'made-up-cpp' }),
    })
    expect(response.status).toBe(400)
  })

  it('returns 409 when the id already exists', async () => {
    const app = makeApp(makeDatabase())
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    const dup = await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    expect(dup.status).toBe(409)
  })

  it('answers a taken id before probing any file', async () => {
    const app = makeApp(makeDatabase())
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    vi.mocked(global.fetch).mockClear()

    const dup = await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })

    expect(dup.status).toBe(409)
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('marks the static check as failed when a HEAD probe rejects', async () => {
    global.fetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 404 }))
    const app = makeApp(makeDatabase())
    const response = await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    expect(response.status).toBe(201)
    const view = await response.json<Record<string, unknown>>()
    const staticCheck = view.staticCheck as { ok: boolean; error?: string }
    expect(staticCheck.ok).toBe(false)
    expect(staticCheck.error).toContain('HEAD')
  })
})

describe('a mesh model on the torch engine', () => {
  it('passes the static check with its pipeline and a covered budget', async () => {
    const view = await createdView(makeApp(makeDatabase()), VALID_MESH_MODEL)
    expect(view.staticCheck).toMatchObject({ ok: true })
  })

  it('fails the static check without a known pipeline, a budget, or with files', async () => {
    const app = makeApp(makeDatabase())
    const unknown = await createdView(app, {
      ...VALID_MESH_MODEL,
      id: 'sf3d',
      cliDefaults: { ...VALID_MESH_MODEL.cliDefaults, pipeline: 'sf3d' },
    })
    expect(unknown.staticCheck.error).toContain('cliDefaults.pipeline must be one of pixal3d')
    const unbudgeted = await createdView(app, {
      ...VALID_MESH_MODEL,
      id: 'no-budget',
      cliDefaults: { ...VALID_MESH_MODEL.cliDefaults, maxVramGib: undefined },
    })
    expect(unbudgeted.staticCheck.error).toContain('cliDefaults.maxVramGib')
    const uncovered = await createdView(app, {
      ...VALID_MESH_MODEL,
      id: 'small',
      vramGbEstimate: 8,
    })
    expect(uncovered.staticCheck.error).toContain('vramGbEstimate must cover')
    const withFiles = await createdView(app, {
      ...VALID_MESH_MODEL,
      id: 'files',
      files: [{ role: 'model', url: 'https://example.invalid/m.bin', filename: 'm.bin' }],
    })
    expect(withFiles.staticCheck.error).toContain('downloads no files')
  })

  it("verifies at the model's own budget", async () => {
    const database = makeDatabase()
    const app = makeApp(database)
    await createdView(app, VALID_MESH_MODEL)
    const response = await app.request('/models/pixal3d/verify-run', { method: 'POST' })
    expect(response.status).toBe(201)
    const { verificationJobId } = await response.json<{ verificationJobId: string }>()
    const job = await database
      .select()
      .from(graphicsJobs)
      .where(eq(graphicsJobs.id, verificationJobId))
      .get()
    expect(job!.kind).toBe('mesh')
    expect(job!.vramGbEstimate).toBe(18)
    expect(JSON.parse(job!.task!)).toMatchObject({ kind: 'mesh', ext: 'glb' })
    expect(JSON.parse(job!.modelSource!)).toMatchObject({
      engine: 'torch',
      cliDefaults: { pipeline: 'pixal3d', maxVramGib: 16.5 },
    })
  })
})

/** The registry row `unlimited-svg` (models-and-profiles.md, "SVG model"). */
const VALID_SVG_MODEL = {
  id: 'unlimited-svg',
  displayName: 'Unlimited-SVG',
  kind: 'svg',
  engine: 'torch',
  vramGbEstimate: 14,
  files: [],
  cliDefaults: {
    cfgScale: 1,
    steps: 1,
    width: 2048,
    height: 2048,
    pipeline: 'unlimited_svg',
    maxVramGib: 13.5,
  },
  supportedFields: ['image', 'temperature'],
  exposedFields: ['image', 'temperature'],
} as const

describe('an svg model on the torch engine', () => {
  it('passes the static check with its pipeline and a covered budget', async () => {
    const view = await createdView(makeApp(makeDatabase()), VALID_SVG_MODEL)
    expect(view.staticCheck).toMatchObject({ ok: true })
  })

  it('fails the static check with a pipeline that makes another kind', async () => {
    const app = makeApp(makeDatabase())
    const meshPipeline = await createdView(app, {
      ...VALID_SVG_MODEL,
      id: 'svg-on-pixal3d',
      cliDefaults: { ...VALID_SVG_MODEL.cliDefaults, pipeline: 'pixal3d' },
    })
    expect(meshPipeline.staticCheck.error).toContain(
      'cliDefaults.pipeline pixal3d makes mesh models, not svg',
    )
    const svgPipeline = await createdView(app, {
      ...VALID_MESH_MODEL,
      id: 'mesh-on-unlimited-svg',
      cliDefaults: { ...VALID_MESH_MODEL.cliDefaults, pipeline: 'unlimited_svg' },
    })
    expect(svgPipeline.staticCheck.error).toContain(
      'cliDefaults.pipeline unlimited_svg makes svg models, not mesh',
    )
  })
})

/** The registry row `ideogram-4.6-dev` (models-and-profiles.md, "Torch image model"). */
const VALID_TORCH_IMAGE_MODEL = {
  id: 'ideogram-4.6-dev',
  displayName: 'Ideogram 4.6 dev',
  kind: 'image',
  engine: 'torch',
  vramGbEstimate: 12.5,
  files: [],
  cliDefaults: {
    cfgScale: 1,
    steps: 12,
    width: 1024,
    height: 1024,
    pipeline: 'ideogram46',
    maxVramGib: 12.5,
  },
  supportedFields: ['prompt', 'refImage', 'seed', 'widthHeight', 'ext'],
  exposedFields: ['prompt', 'refImage', 'seed', 'widthHeight', 'ext'],
} as const

describe('an image model on the torch engine', () => {
  it('passes the static check with its pipeline and a covered budget', async () => {
    const view = await createdView(makeApp(makeDatabase()), VALID_TORCH_IMAGE_MODEL)
    expect(view.staticCheck).toMatchObject({ ok: true })
  })

  it('fails the static check on a pipeline that makes another kind', async () => {
    const app = makeApp(makeDatabase())
    const onAMeshPipeline = await createdView(app, {
      ...VALID_TORCH_IMAGE_MODEL,
      id: 'image-on-pixal3d',
      cliDefaults: { ...VALID_TORCH_IMAGE_MODEL.cliDefaults, pipeline: 'pixal3d' },
    })
    expect(onAMeshPipeline.staticCheck.error).toContain(
      'cliDefaults.pipeline pixal3d makes mesh models, not image',
    )
    const meshOnIdeogram = await createdView(app, {
      ...VALID_MESH_MODEL,
      id: 'mesh-on-ideogram46',
      cliDefaults: { ...VALID_MESH_MODEL.cliDefaults, pipeline: 'ideogram46' },
    })
    expect(meshOnIdeogram.staticCheck.error).toContain(
      'cliDefaults.pipeline ideogram46 makes image models, not mesh',
    )
  })
})

/** The registry row `tf2onnx` (model-conversion.md, "The job"). */
const VALID_CONVERT_MODEL = {
  id: 'tf2onnx',
  displayName: 'tf2onnx',
  kind: 'model_convert',
  engine: 'convert',
  vramGbEstimate: 0,
  files: [],
  cliDefaults: { cfgScale: 0, steps: 0, width: 0, height: 0 },
  supportedFields: ['source', 'opset', 'gateSet', 'references'],
  exposedFields: ['source', 'opset', 'gateSet', 'references'],
} as const

describe('a model_convert model on the convert engine', () => {
  it('passes the static check with no files and no VRAM', async () => {
    const view = await createdView(makeApp(makeDatabase()), VALID_CONVERT_MODEL)
    expect(view.staticCheck).toEqual({ ok: true, checkedAt: stringMatching(/T/), fileSizes: {} })
  })

  it('fails the static check with files, VRAM, or another kind', async () => {
    const app = makeApp(makeDatabase())
    const withFiles = await createdView(app, {
      ...VALID_CONVERT_MODEL,
      id: 'files',
      files: [{ role: 'model', url: 'https://example.invalid/m.bin', filename: 'm.bin' }],
    })
    expect(withFiles.staticCheck.error).toContain('a convert model downloads no files')
    const withVram = await createdView(app, {
      ...VALID_CONVERT_MODEL,
      id: 'vram',
      vramGbEstimate: 2,
    })
    expect(withVram.staticCheck.error).toContain('a convert model runs on the CPU')
    const asImage = await createdView(app, {
      ...VALID_CONVERT_MODEL,
      id: 'image',
      kind: 'image',
      supportedFields: ['prompt'],
      exposedFields: ['prompt'],
    })
    expect(asImage.staticCheck.error).toContain('engine convert runs model_convert models only')
  })

  it('verifies with a conversion job on the CPU', async () => {
    const database = makeDatabase()
    const app = makeApp(database)
    await createdView(app, VALID_CONVERT_MODEL)
    const response = await app.request('/models/tf2onnx/verify-run', { method: 'POST' })
    expect(response.status).toBe(201)
    const { verificationJobId } = await response.json<{ verificationJobId: string }>()
    const job = await database
      .select()
      .from(graphicsJobs)
      .where(eq(graphicsJobs.id, verificationJobId))
      .get()
    expect(job).toMatchObject({ kind: 'model_convert', vramGbEstimate: 0 })
    expect(JSON.parse(job!.task!)).toMatchObject({ kind: 'model_convert', converter: 'tf2onnx' })
    expect(JSON.parse(job!.modelSource!)).toMatchObject({ engine: 'convert', files: [] })
  })
})

/** A sound model on the sa3-cpp engine (models-and-profiles.md, "Sound model"). */
const VALID_SOUND_MODEL = {
  id: 'stable-audio-3-small-sfx',
  displayName: 'Stable Audio 3 Small SFX',
  kind: 'sound',
  engine: 'sa3-cpp',
  vramGbEstimate: 3,
  files: ['tokenizer', 'text-encoder', 'conditioner', 'diffusion-model', 'vae'].map((role) => ({
    role,
    url: `https://example.invalid/${role}.gguf`,
    filename: `${role}.gguf`,
  })),
  cliDefaults: { cfgScale: 1, steps: 8, width: 0, height: 0, maxSeconds: 60 },
  supportedFields: ['prompt', 'seconds', 'seed', 'loop', 'ext'],
  exposedFields: ['prompt', 'seconds', 'seed', 'loop', 'ext'],
} as const

describe('a sound model on the sa3-cpp engine', () => {
  it('passes the static check with its five files and its longest sound', async () => {
    const view = await createdView(makeApp(makeDatabase()), VALID_SOUND_MODEL)
    expect(view.staticCheck.ok).toBe(true)
  })

  it('fails the static check without a role, without maxSeconds, or as another kind', async () => {
    const app = makeApp(makeDatabase())
    const noConditioner = await createdView(app, {
      ...VALID_SOUND_MODEL,
      id: 'no-conditioner',
      files: VALID_SOUND_MODEL.files.filter((file) => file.role !== 'conditioner'),
    })
    expect(noConditioner.staticCheck.error).toContain(
      'an sa3-cpp model needs one file of each role: conditioner missing',
    )
    const noLength = await createdView(app, {
      ...VALID_SOUND_MODEL,
      id: 'no-length',
      cliDefaults: { cfgScale: 1, steps: 8, width: 0, height: 0 },
    })
    expect(noLength.staticCheck.error).toContain(
      'cliDefaults.maxSeconds (the longest sound) is required for engine sa3-cpp',
    )
    const asImage = await createdView(app, {
      ...VALID_SOUND_MODEL,
      id: 'image',
      kind: 'image',
      supportedFields: ['prompt'],
      exposedFields: ['prompt'],
    })
    expect(asImage.staticCheck.error).toContain('engine sa3-cpp runs sound models only')
  })

  it('verifies with a one-second sound', async () => {
    const database = makeDatabase()
    const app = makeApp(database)
    await createdView(app, VALID_SOUND_MODEL)
    const response = await app.request('/models/stable-audio-3-small-sfx/verify-run', {
      method: 'POST',
    })
    expect(response.status).toBe(201)
    const { verificationJobId } = await response.json<{ verificationJobId: string }>()
    const job = await database
      .select()
      .from(graphicsJobs)
      .where(eq(graphicsJobs.id, verificationJobId))
      .get()
    expect(job).toMatchObject({ kind: 'sound', vramGbEstimate: 3 })
    expect(JSON.parse(job!.task!)).toEqual({
      kind: 'sound',
      prompt: 'verification',
      seconds: 1,
      seed: 0,
      ext: 'wav',
    })
    expect(JSON.parse(job!.modelSource!)).toMatchObject({
      engine: 'sa3-cpp',
      cliDefaults: { maxSeconds: 60 },
    })
  })
})

describe('GET /models', () => {
  it('returns an empty list when nothing is registered', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ models: [] })
  })

  it('filters by kind', async () => {
    const database = makeDatabase()
    const app = makeApp(database)
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...VALID_SD_CPP_MODEL,
        id: 'synthetic-llm',
        kind: 'llm',
        engine: 'synthetic',
        files: [],
        supportedFields: ['messages', 'maxTokens', 'temperature', 'images'],
        exposedFields: ['messages', 'maxTokens'],
      }),
    })
    const imageOnly = await app.request('/models?kind=image')
    const llmOnly = await app.request('/models?kind=llm')
    expect((await imageOnly.json<{ models: unknown[] }>()).models).toHaveLength(1)
    expect((await llmOnly.json<{ models: unknown[] }>()).models).toHaveLength(1)
  })
})

describe('GET /models/:id', () => {
  it('returns 404 when the model is missing', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models/missing')
    expect(response.status).toBe(404)
  })
})

describe('a request body that is not JSON', () => {
  // STUDIO-WORKER-G: an empty PATCH body threw out of the route as an unhandled 500.
  it.each([
    ['POST', '/models', ''],
    ['POST', '/models', 'not json'],
    ['POST', '/models/from-huggingface', ''],
    ['PATCH', '/models/flux1-dev', ''],
    ['PATCH', '/models/flux1-dev', '{"enabled": tru'],
  ])('answers %s %s with 400, never a 500 (body %j)', async (method, path, body) => {
    const app = makeApp(makeDatabase())
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    const response = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body,
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'the request body must be JSON' })
  })
})

describe('POST /models/from-huggingface', () => {
  it.each(['null', '[]', '"https://huggingface.co/a/b"', '{"url": 3}'])(
    'asks a Hugging Face add for its url when the JSON names none (body %s)',
    async (body) => {
      const response = await makeApp(makeDatabase()).request('/models/from-huggingface', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      })
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: 'url is required' })
    },
  )
})

describe('PATCH /models/:id', () => {
  it('merges the body over the existing row and re-runs the static check', async () => {
    const app = makeApp(makeDatabase())
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    const patch = await app.request('/models/flux1-dev', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ description: 'Updated description' }),
    })
    expect(patch.status).toBe(200)
    const view = await patch.json<Record<string, unknown>>()
    expect(view.description).toBe('Updated description')
    expect(view.id).toBe('flux1-dev')
  })

  it('keeps the parameter schema and the overrides a patch does not name', async () => {
    const database = makeDatabase()
    const app = makeApp(database)
    const schema = [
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
    ]
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_SD_CPP_MODEL, parameterSchema: schema }),
    })
    await database
      .update(studioModels)
      .set({ parameterOverridesJson: '{"scheduler":"karras"}' })
      .where(eq(studioModels.id, 'flux1-dev'))
    const patch = await app.request('/models/flux1-dev', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ description: 'Updated description' }),
    })
    expect(patch.status).toBe(200)
    expect((await patch.json<{ parameterSchema: unknown }>()).parameterSchema).toEqual(schema)
    const row = await database
      .select()
      .from(studioModels)
      .where(eq(studioModels.id, 'flux1-dev'))
      .get()
    expect(row?.parameterOverridesJson).toBe('{"scheduler":"karras"}')
  })

  it('rejects a patch that breaks the exposed ⊆ supported invariant', async () => {
    const app = makeApp(makeDatabase())
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    const patch = await app.request('/models/flux1-dev', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ exposedFields: ['initImage'] }),
    })
    expect(patch.status).toBe(400)
  })
})

describe('DELETE /models/:id', () => {
  it('deletes an existing model', async () => {
    const app = makeApp(makeStudioTestDatabase())
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    const response = await app.request('/models/flux1-dev', { method: 'DELETE' })
    expect(response.status).toBe(200)
    const after = await app.request('/models/flux1-dev')
    expect(after.status).toBe(404)
  })

  it('404s when the model is missing', async () => {
    const app = makeApp(makeStudioTestDatabase())
    const response = await app.request('/models/missing', { method: 'DELETE' })
    expect(response.status).toBe(404)
  })

  it('409s and names the profiles that bind the model as their default', async () => {
    const database = makeStudioTestDatabase()
    const app = makeApp(database)
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    await database
      .insert(studioTaskProfiles)
      .values([
        { id: 'sprite', displayName: 'Sprite', kind: 'image', defaultModelId: 'flux1-dev' },
        { id: 'backdrop', displayName: 'Backdrop', kind: 'image', defaultModelId: 'flux1-dev' },
        { id: 'icon', displayName: 'Icon', kind: 'image', defaultModelId: null },
      ])
      .run()

    const response = await app.request('/models/flux1-dev', { method: 'DELETE' })

    expect(response.status).toBe(409)
    const body = await response.json<{ error: string; referencedBy: string[] }>()
    expect(body.referencedBy.toSorted()).toEqual(['profile:backdrop', 'profile:sprite'])
    expect((await app.request('/models/flux1-dev')).status).toBe(200)
  })

  it('deletes a model no profile binds', async () => {
    const database = makeStudioTestDatabase()
    const app = makeApp(database)
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
    await database
      .insert(studioTaskProfiles)
      .values({ id: 'sprite', displayName: 'Sprite', kind: 'image', defaultModelId: 'other' })
      .run()

    const response = await app.request('/models/flux1-dev', { method: 'DELETE' })

    expect(response.status).toBe(200)
  })
})

describe('the static check on a model that offloads without mmap', () => {
  const OFFLOAD_WITHOUT_MMAP =
    'cliDefaults.offloadToCpu without mmap: sd-cli pins a copy of every weight in RAM for the whole job; add "mmap": true to cliDefaults'
  const post = (app: ReturnType<typeof makeApp>, cliDefaults: Record<string, unknown>) =>
    app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...VALID_SD_CPP_MODEL, cliDefaults }),
    })
  const BASE = VALID_SD_CPP_MODEL.cliDefaults

  it('saves the model as sent and fails the check with the fix', async () => {
    const response = await post(makeApp(makeDatabase()), { ...BASE, offloadToCpu: true })

    expect(response.status).toBe(201)
    const view = await response.json<{
      cliDefaults: Record<string, unknown>
      staticCheck: { ok: boolean; error?: string }
    }>()
    expect(view.cliDefaults).toEqual({ ...BASE, offloadToCpu: true })
    expect(view.staticCheck).toMatchObject({ ok: false, error: OFFLOAD_WITHOUT_MMAP })
  })

  it('warns about an explicit mmap false too', async () => {
    const response = await post(makeApp(makeDatabase()), {
      ...BASE,
      offloadToCpu: true,
      mmap: false,
    })
    const view = await response.json<{ staticCheck: { ok: boolean; error?: string } }>()
    expect(view.staticCheck).toMatchObject({ ok: false, error: OFFLOAD_WITHOUT_MMAP })
  })

  it('passes a model that offloads and memory-maps, or does not offload', async () => {
    for (const cliDefaults of [{ ...BASE, offloadToCpu: true, mmap: true }, BASE]) {
      const response = await post(makeApp(makeDatabase()), cliDefaults)
      const view = await response.json<{ staticCheck: { ok: boolean } }>()
      expect(view.staticCheck.ok).toBe(true)
    }
  })

  it('passes and keeps a model that sets keepWarmSeconds (worker-pool.md, Warm models)', async () => {
    const response = await post(makeApp(makeDatabase()), { ...BASE, keepWarmSeconds: 300 })
    const view = await response.json<{
      cliDefaults: Record<string, unknown>
      staticCheck: { ok: boolean }
    }>()
    expect(view.staticCheck.ok).toBe(true)
    expect(view.cliDefaults.keepWarmSeconds).toBe(300)
  })

  it('clears the warning once a patch adds mmap', async () => {
    const app = makeApp(makeDatabase())
    await post(app, { ...BASE, offloadToCpu: true })

    const patch = await app.request('/models/flux1-dev', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cliDefaults: { ...BASE, offloadToCpu: true, mmap: true } }),
    })

    expect(patch.status).toBe(200)
    const view = await patch.json<{ staticCheck: { ok: boolean } }>()
    expect(view.staticCheck.ok).toBe(true)
  })

  it('joins the warning with every other failed check', async () => {
    global.fetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 404 }))
    const response = await post(makeApp(makeDatabase()), { ...BASE, offloadToCpu: true })
    const view = await response.json<{ staticCheck: { error?: string } }>()
    expect(view.staticCheck.error).toContain(OFFLOAD_WITHOUT_MMAP)
    expect(view.staticCheck.error).toContain('; HEAD ')
  })
})

describe('POST /models/:id/verify-static', () => {
  it('re-runs the static check and persists the new result', async () => {
    const app = makeApp(makeDatabase())
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })

    // Subsequent HEAD probe fails.
    global.fetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }))
    const response = await app.request('/models/flux1-dev/verify-static', { method: 'POST' })
    expect(response.status).toBe(200)
    const result = await response.json<{ ok: boolean; error?: string }>()
    expect(result.ok).toBe(false)
    expect(result.error).toContain('HEAD')
  })
})

describe('POST /models/from-huggingface', () => {
  it('creates a single-file sd-cpp image model from a direct file link', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models/from-huggingface', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url: 'https://huggingface.co/stabilityai/sdxl/resolve/main/sd_xl_base.safetensors',
        vramGbEstimate: 10,
      }),
    })
    expect(response.status).toBe(201)
    const body = await response.json<{
      model: {
        id: string
        engine: string
        kind: string
        enabled: boolean
        vramGbEstimate: number
        addedBy: string | null
      }
      staticCheck: { ok: boolean }
    }>()
    expect(body.model.id).toBe('sdxl-sd_xl_base')
    expect(body.model.engine).toBe('sd-cpp')
    expect(body.model.kind).toBe('image')
    expect(body.model.enabled).toBe(true)
    expect(body.model.vramGbEstimate).toBe(10)
    expect(body.model.addedBy).toBe('agent-cli (on behalf of 7d3e91ab)')
    expect(body.staticCheck.ok).toBe(true)
  })

  it('rejects a missing url', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models/from-huggingface', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(response.status).toBe(400)
  })

  it('rejects a direct link that is not a weight file', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models/from-huggingface', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://huggingface.co/org/repo/blob/main/config.json' }),
    })
    expect(response.status).toBe(400)
    const body = await response.json<{ error: string }>()
    expect(body.error).toContain('not a model weight')
  })

  it('409s when the resolved model id already exists', async () => {
    const database = makeDatabase()
    const app = makeApp(database)
    const url = 'https://huggingface.co/org/repo/resolve/main/model.safetensors'
    const first = await app.request('/models/from-huggingface', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    })
    expect(first.status).toBe(201)
    const second = await app.request('/models/from-huggingface', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    })
    expect(second.status).toBe(409)
  })
})

describe('POST /models/:id/verify-run', () => {
  async function createModel(app: ReturnType<typeof makeApp>) {
    await app.request('/models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(VALID_SD_CPP_MODEL),
    })
  }

  it('enqueues a queued verification job and returns its id', async () => {
    const database = makeDatabase()
    const app = makeApp(database)
    await createModel(app)
    const response = await app.request('/models/flux1-dev/verify-run', { method: 'POST' })
    expect(response.status).toBe(201)
    const body = await response.json<{ verificationJobId: string }>()
    expect(body.verificationJobId).toMatch(/^verify-flux1-dev-/)

    const job = await database
      .select()
      .from(graphicsJobs)
      .where(eq(graphicsJobs.id, body.verificationJobId))
      .get()
    expect(job).toBeTruthy()
    expect(job!.gameId).toBe('_verification')
    expect(job!.status).toBe('queued')
    expect(job!.model).toBe('flux1-dev')
    expect(job!.kind).toBe('image')
    expect(JSON.parse(job!.task!)).toMatchObject({ kind: 'image', steps: 2 })
    expect(job!.modelSource).toBeTruthy()
  })

  it('404s when the model is missing', async () => {
    const app = makeApp(makeDatabase())
    const response = await app.request('/models/ghost/verify-run', { method: 'POST' })
    expect(response.status).toBe(404)
  })

  it('400s when the model is disabled', async () => {
    const app = makeApp(makeDatabase())
    await createModel(app)
    await app.request('/models/flux1-dev', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    })
    const response = await app.request('/models/flux1-dev/verify-run', { method: 'POST' })
    expect(response.status).toBe(400)
  })
})

describe('the answers the Settings UI reads', () => {
  const post = (app: ReturnType<typeof makeApp>, path: string, body: unknown) =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

  it('decode through the shared registry decoders', async () => {
    const database = makeStudioTestDatabase()
    const app = makeApp(database)
    const created = await decodedBody(
      await post(app, '/models', VALID_SD_CPP_MODEL),
      decodeModelView,
    )
    vi.mocked(global.fetch).mockRejectedValueOnce(new Error('offline'))
    const added = await decodedBody(
      await post(app, '/models/from-huggingface', {
        url: 'https://huggingface.co/stabilityai/sdxl/resolve/main/sd_xl_base.safetensors',
      }),
      decodeHuggingFaceModelAnswer,
    )
    const listed = await decodedBody(await app.request('/models'), decodeModelsAnswer)
    const queued = await decodedBody(
      await app.request('/models/flux1-dev/verify-run', { method: 'POST' }),
      decodeVerificationAnswer,
    )
    await database
      .insert(studioTaskProfiles)
      .values({ id: 'sprite', displayName: 'Sprite', kind: 'image', defaultModelId: 'flux1-dev' })
      .run()
    const refused = await decodedBody(
      await app.request('/models/flux1-dev', { method: 'DELETE' }),
      decodeModelInUse,
    )

    expect(created).toMatchObject({ ok: true, value: { staticCheck: { ok: true } } })
    expect(added).toMatchObject({ ok: true, value: { staticCheck: { ok: false } } })
    const ids = listed.ok ? listed.value.models.map(({ id }) => id) : [listed.reason]
    expect(ids).toContain('flux1-dev')
    expect(ids).toContain('sdxl-sd_xl_base')
    expect(queued.ok).toBe(true)
    expect(refused).toEqual({ ok: true, value: { referencedBy: ['profile:sprite'] } })
  })
})
