// Rules: public-api.md (Asset files): the studio decides what a file is, where it is kept, and how it is served.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { OWNER_EMAIL, type StudioWorker, startStudioWorker } from '../../test/worker/studioWorker'

const GENERATION = '/api/v1/generation'
const MODULES = [GENERATION, '/api/v1/music', '/api/v1/sfx']
const PAGE = '<!doctype html><p>a page</p>'

let studio: StudioWorker
let cookie: string

beforeAll(async () => {
  studio = await startStudioWorker()
  cookie = await studio.signIn(OWNER_EMAIL)
})

afterAll(() => studio.dispose())

const PICTURE = {
  game: 'demo',
  type: 'image',
  name: 'hill',
  ext: 'png',
  declared: 'image/png',
  data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]) as
    | Uint8Array<ArrayBuffer>
    | string,
}

const upload = (changes: Partial<typeof PICTURE>, api = GENERATION) => {
  const { data, declared, ...fields } = { ...PICTURE, ...changes }
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) body.set(name, value)
  body.set('file', new File([data], 'file', { type: declared }))
  return studio.request(`${api}/assets/upload`, { method: 'POST', body, cookie })
}

const rollBack = (folder: string, ext: string) =>
  studio.request(`${GENERATION}/assets/${folder}/rollback`, {
    method: 'PUT',
    body: JSON.stringify({ version: 1, ext }),
    cookie,
  })

const stored = async (key: string, body: string, contentType: string, range?: string) => {
  await studio.env.STUDIO_ASSETS.put(key, body, { httpMetadata: { contentType } })
  return studio.request(
    `${GENERATION}/assets/${key}`,
    range === undefined ? {} : { headers: { range } },
  )
}

const errorOf = async (response: Response) => (await response.json<{ error: string }>()).error

describe('an uploaded asset', () => {
  it.each(MODULES)('is refused by %s when it is a page', async (api) => {
    const response = await upload(
      { name: 'page', ext: 'html', declared: 'text/html', data: PAGE },
      api,
    )

    expect(response.status).toBe(415)
    expect(await errorOf(response)).toContain('html')
  })

  it('is refused when its bytes are not what its extension says', async () => {
    const response = await upload({ name: 'page', data: PAGE })

    expect(response.status).toBe(415)
    expect(await errorOf(response)).toBe('the file is not a png')
  })

  it('is served as what it is, whatever type its sender declares', async () => {
    const sent = await upload({ name: 'declared', declared: 'text/html' })
    const served = await studio.request(`${GENERATION}/assets/demo/image/declared/latest.png`)

    expect(sent.status).toBe(201)
    expect(served.headers.get('content-type')).toBe('image/png')
  })

  it.each([
    { game: 'other/image' },
    { type: 'image/hill' },
    { type: 'Image' },
    { name: 'hill/v1.png' },
    { name: '..' },
    { name: '' },
    { ext: 'png/x' },
  ])('is refused when a part of its path is out of shape: %o', async (part) => {
    const response = await upload(part)

    expect(response.status).toBe(400)
    expect(await errorOf(response)).toMatch(/^an asset’s/)
  })
})

describe('a stored asset', () => {
  it.each([undefined, 'bytes=0-3'])(
    'is opaque bytes when its type is not one the studio keeps (range %s)',
    async (range) => {
      const served = await stored('demo/image/old/latest.html', PAGE, 'text/html', range)

      expect(served.status).toBe(range === undefined ? 200 : 206)
      expect(served.headers.get('content-type')).toBe('application/octet-stream')
    },
  )

  it.each(['image/webp', 'text/html', 'image/svg+xml'])(
    'is never sniffed and runs nothing, stored as %s',
    async (contentType) => {
      const served = await stored('demo/image/any/latest.webp', 'any', contentType)

      expect(served.headers.get('x-content-type-options')).toBe('nosniff')
      expect(served.headers.get('content-security-policy')).toContain('sandbox')
    },
  )
})

describe('a stored song', () => {
  it('is never sniffed, and plays when it is opened by itself', async () => {
    const served = await stored('demo/music/tune/latest.mp3', 'ID3', 'audio/mpeg')

    expect(served.headers.get('content-type')).toBe('audio/mpeg')
    expect(served.headers.get('x-content-type-options')).toBe('nosniff')
    expect(served.headers.get('content-security-policy')).toBeNull()
  })
})

describe('a rollback', () => {
  it('puts an earlier version back', async () => {
    await upload({ name: 'rolled' })

    const response = await rollBack('demo/image/rolled', 'png')

    expect(response.status).toBe(200)
  })

  it.each([
    ['demo%2Fimage/image/hill', 'png'],
    ['demo/image%2Fhill/hill', 'png'],
    ['demo/image/hill%2Fv1', 'png'],
    ['demo/image/hill', 'png/x'],
  ])('is refused when a part of its path is out of shape: %s, %s', async (folder, ext) => {
    const response = await rollBack(folder, ext)

    expect(response.status).toBe(400)
    expect(await errorOf(response)).toMatch(/^an asset’s/)
  })
})
