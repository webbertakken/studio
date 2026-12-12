import { describe, expect, it } from 'vitest'
import type { PlaygroundImage } from '../../src/shared/types/playground'
import { parseArgs } from '../args'
import { StudioClient, TokenFile } from '../client/index'
import { findCommand, type CommandContext } from '../registry'
import { playgroundCommands } from './playground'

const DONE: PlaygroundImage = {
  id: 'pic-1',
  parentId: null,
  origin: 'generate',
  prompt: 'an owl',
  role: 'generate',
  modelId: 'qwen-image-2512',
  route: 'local',
  status: 'done',
  error: null,
  asset: null,
  picturePath: '/api/v1/playground/images/pic-1/picture',
  width: 1024,
  height: 1024,
  estimateMicroUsd: 0,
  shape: null,
  createdAt: '2026-10-04T12:00:00.000Z',
}

/** Runs `playground generate` against a studio whose picture is done at once; returns the posts. */
const run = async (argv: ReadonlyArray<string>) => {
  const posted: unknown[] = []
  const fetchImpl: typeof fetch = async (_url, init) => {
    if (init?.method === 'POST') {
      posted.push(typeof init.body === 'string' ? JSON.parse(init.body) : null)
      return Response.json({ image: DONE })
    }
    return Response.json({ images: [DONE] })
  }
  const args = parseArgs(argv)
  const found = findCommand(playgroundCommands, args.positionals)
  if (found === null) throw new Error(`no command ${argv.join(' ')}`)
  const context: CommandContext = {
    args,
    operands: found.operands,
    studio: 'https://studio.test',
    client: () => new StudioClient('https://studio.test', { get: async () => 'token' }, fetchImpl),
    tokenFile: new TokenFile(),
    fetchImpl,
    say: () => undefined,
    openBrowser: async () => false,
  }
  await found.command.run(context)
  return posted
}

describe('playground generate', () => {
  it('asks for a square picture with --size square', async () => {
    const posted = await run(['playground', 'generate', '--prompt', 'an owl', '--size', 'square'])
    expect(posted).toEqual([{ prompt: 'an owl', size: 'square' }])
  })

  it('asks for a 512 picture with --size small-square', async () => {
    const posted = await run([
      'playground',
      'generate',
      '--prompt',
      'an owl',
      '--size',
      'small-square',
    ])
    expect(posted).toEqual([{ prompt: 'an owl', size: 'small-square' }])
  })

  it('leaves the size to the studio without --size', async () => {
    expect(await run(['playground', 'generate', '--prompt', 'an owl'])).toEqual([
      { prompt: 'an owl' },
    ])
  })

  it('refuses a size the studio does not know', async () => {
    await expect(
      run(['playground', 'generate', '--prompt', 'an owl', '--size', 'huge']),
    ).rejects.toThrow('the size is landscape, square or small-square')
  })
})

/** Runs a playground command and returns each POST's path and body. */
const runPosts = async (argv: ReadonlyArray<string>) => {
  const posts: Array<{ path: string; body: unknown }> = []
  const fetchImpl: typeof fetch = async (url, init) => {
    if (init?.method === 'POST') {
      posts.push({
        path: new URL(url instanceof Request ? url.url : url).pathname,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
      })
      return Response.json({ image: DONE })
    }
    return Response.json({ images: [DONE] })
  }
  const args = parseArgs(argv)
  const found = findCommand(playgroundCommands, args.positionals)
  if (found === null) throw new Error(`no command ${argv.join(' ')}`)
  await found.command.run({
    args,
    operands: found.operands,
    studio: 'https://studio.test',
    client: () => new StudioClient('https://studio.test', { get: async () => 'token' }, fetchImpl),
    tokenFile: new TokenFile(),
    fetchImpl,
    say: () => undefined,
    openBrowser: async () => false,
  })
  return posts
}

describe('playground iterate', () => {
  it('asks the studio to change a whole picture by its id', async () => {
    const posts = await runPosts(['playground', 'iterate', 'pic-0', '--prompt', 'open its eyes'])
    expect(posts).toEqual([
      { path: '/api/v1/playground/images/pic-0/iterate', body: { prompt: 'open its eyes' } },
    ])
  })

  it('passes the model with --model', async () => {
    const posts = await runPosts([
      'playground',
      'iterate',
      'pic-0',
      '--prompt',
      'open its eyes',
      '--model',
      'qwen-image-edit-2511',
    ])
    expect(posts[0]?.body).toEqual({ prompt: 'open its eyes', modelId: 'qwen-image-edit-2511' })
  })

  it('refuses without a picture id', async () => {
    await expect(runPosts(['playground', 'iterate', '--prompt', 'open its eyes'])).rejects.toThrow(
      'Missing picture id',
    )
  })

  it('refuses without a prompt', async () => {
    await expect(runPosts(['playground', 'iterate', 'pic-0'])).rejects.toThrow('a prompt is needed')
  })
})

describe('playground save', () => {
  it('waits for a picture by its id and posts nothing', async () => {
    expect(await runPosts(['playground', 'save', 'pic-1'])).toEqual([])
  })

  it('finds a picture by a prefix of its id', async () => {
    expect(await runPosts(['playground', 'save', 'pic'])).toEqual([])
  })

  it('refuses without a picture id', async () => {
    await expect(runPosts(['playground', 'save'])).rejects.toThrow('Missing picture id')
  })
})
