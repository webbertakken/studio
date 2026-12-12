import { describe, expect, it, vi } from 'vitest'
import {
  baseName,
  buildHuggingFaceModelDraft,
  huggingFaceModelId,
  isWeightFile,
  parseHuggingFaceUrl,
  resolveDownloadUrl,
  resolveHuggingFaceModel,
} from './huggingFace'

describe('parseHuggingFaceUrl', () => {
  it('parses a bare org/repo', () => {
    expect(parseHuggingFaceUrl('stabilityai/sdxl')).toEqual({
      ok: true,
      value: { org: 'stabilityai', repo: 'sdxl', rev: 'main' },
    })
  })

  it('parses a full repo URL', () => {
    expect(parseHuggingFaceUrl('https://huggingface.co/org/repo')).toEqual({
      ok: true,
      value: { org: 'org', repo: 'repo', rev: 'main' },
    })
  })

  it('parses a blob file URL and keeps rev + nested path', () => {
    const result = parseHuggingFaceUrl(
      'https://huggingface.co/org/repo/blob/v2/sub/dir/model.safetensors',
    )
    expect(result).toEqual({
      ok: true,
      value: { org: 'org', repo: 'repo', rev: 'v2', filePath: 'sub/dir/model.safetensors' },
    })
  })

  it('parses a resolve file URL', () => {
    const result = parseHuggingFaceUrl('https://hf.co/org/repo/resolve/main/model.gguf')
    expect(result).toEqual({
      ok: true,
      value: { org: 'org', repo: 'repo', rev: 'main', filePath: 'model.gguf' },
    })
  })

  it('ignores query strings and the ?download=true suffix', () => {
    const result = parseHuggingFaceUrl(
      'https://huggingface.co/org/repo/resolve/main/model.safetensors?download=true',
    )
    expect(result.ok && result.value.filePath).toBe('model.safetensors')
  })

  it('rejects empty input', () => {
    expect(parseHuggingFaceUrl('   ').ok).toBe(false)
  })

  it('rejects a non-huggingface host', () => {
    expect(parseHuggingFaceUrl('https://example.com/org/repo').ok).toBe(false)
  })

  it('rejects a URL without a repo', () => {
    expect(parseHuggingFaceUrl('https://huggingface.co/org').ok).toBe(false)
  })
})

describe('weight file helpers', () => {
  it('recognises weight extensions case-insensitively', () => {
    expect(isWeightFile('Model.SAFETENSORS')).toBe(true)
    expect(isWeightFile('a.gguf')).toBe(true)
    expect(isWeightFile('a.ckpt')).toBe(true)
    expect(isWeightFile('readme.md')).toBe(false)
    expect(isWeightFile('config.json')).toBe(false)
  })

  it('extracts the base name', () => {
    expect(baseName('a/b/c.safetensors')).toBe('c.safetensors')
    expect(baseName('flat.gguf')).toBe('flat.gguf')
  })

  it('builds a slug id from repo + filename', () => {
    expect(huggingFaceModelId('SDXL-Turbo', 'Model V1.safetensors')).toBe('sdxl-turbo-model-v1')
  })

  it('builds a resolve download url', () => {
    expect(resolveDownloadUrl({ org: 'o', repo: 'r', rev: 'main' }, 'm.safetensors')).toBe(
      'https://huggingface.co/o/r/resolve/main/m.safetensors',
    )
  })
})

describe('buildHuggingFaceModelDraft', () => {
  it('produces a valid single-file sd-cpp image model', () => {
    const draft = buildHuggingFaceModelDraft(
      { org: 'org', repo: 'repo', rev: 'main' },
      'sub/model.safetensors',
    )
    expect(draft.kind).toBe('image')
    expect(draft.engine).toBe('sd-cpp')
    expect(draft.files).toHaveLength(1)
    expect(draft.files[0]).toMatchObject({
      role: 'model',
      filename: 'model.safetensors',
      url: 'https://huggingface.co/org/repo/resolve/main/sub/model.safetensors',
    })
    expect(draft.cliDefaults.steps).toBeGreaterThan(0)
    // exposed must be a subset of supported.
    expect(draft.exposedFields.every((f) => draft.supportedFields.includes(f))).toBe(true)
  })

  it('honours an explicit display name + VRAM', () => {
    const draft = buildHuggingFaceModelDraft({ org: 'o', repo: 'r', rev: 'main' }, 'm.gguf', {
      displayName: 'My model',
      vramGbEstimate: 16,
    })
    expect(draft.displayName).toBe('My model')
    expect(draft.vramGbEstimate).toBe(16)
  })
})

describe('resolveHuggingFaceModel', () => {
  it('resolves a direct file link offline', async () => {
    const result = await resolveHuggingFaceModel(
      'https://huggingface.co/org/repo/resolve/main/model.safetensors',
    )
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.draft.files[0]!.filename).toBe('model.safetensors')
  })

  it('rejects a direct link to a non-weight file', async () => {
    const result = await resolveHuggingFaceModel(
      'https://huggingface.co/org/repo/blob/main/config.json',
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.status).toBe(400)
  })

  it('resolves a repo link when exactly one weight file exists', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json(
        {
          siblings: [{ rfilename: 'sdxl.safetensors' }, { rfilename: 'README.md' }],
        },
        {
          status: 200,
        },
      ),
    ) as unknown as typeof fetch
    const result = await resolveHuggingFaceModel('https://huggingface.co/org/repo', { fetchImpl })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.draft.files[0]!.filename).toBe('sdxl.safetensors')
  })

  it('errors with candidates when a repo has several weight files', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json(
        { siblings: [{ rfilename: 'a.safetensors' }, { rfilename: 'b.gguf' }] },
        { status: 200 },
      ),
    ) as unknown as typeof fetch
    const result = await resolveHuggingFaceModel('org/repo', { fetchImpl })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.status).toBe(400)
      expect(result.error).toContain('a.safetensors')
      expect(result.error).toContain('b.gguf')
    }
  })

  it('404s when a repo has no weight files', async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ siblings: [{ rfilename: 'README.md' }] }, { status: 200 }),
    ) as unknown as typeof fetch
    const result = await resolveHuggingFaceModel('org/repo', { fetchImpl })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.status).toBe(404)
  })

  it('502s when the HuggingFace API is unreachable', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('nope', { status: 500 }),
    ) as unknown as typeof fetch
    const result = await resolveHuggingFaceModel('org/repo', { fetchImpl })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.status).toBe(502)
  })
})
