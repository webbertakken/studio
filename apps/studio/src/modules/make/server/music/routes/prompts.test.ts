/**
 * Music prompts (docs/specs/015-studio/music-and-sfx.md, "Music prompts"): stored per game, every
 * change a revision, a stale edit refused, a status Webber sets, behind the per-game access check.
 */

import { aPlayerUid } from '../../../../../shared/kernel/testing'
import type { Permission } from '../../../../../shared/kernel'
import { Hono } from 'hono'
import { beforeEach, describe, expect, it } from 'vitest'
import type { StudioActor } from '../../../../../shared/agentAccess'
import { adminPermissions, creatorPermissions } from '../../../../../shared/auth/permissionFixtures'
import type { MusicPrompt, MusicPromptRevision } from '../../../../../shared/musicPrompts/musicPrompt'
import { checkMusicPromptDraft } from '../../../../../shared/musicPrompts/musicPrompt'
import { migratedTestDatabase } from '../../differences/test/testD1'
import { MusicPromptRepository } from '../promptRepository'
import { promptRoutes } from './prompts'

const WEBBER: StudioActor = {
  kind: 'person',
  uid: aPlayerUid('webber'),
  label: 'Webber',
  tokenId: null,
}
const AGENT: StudioActor = {
  kind: 'agent',
  uid: aPlayerUid('webber'),
  label: 'agent-cli (on behalf of 7d3e91ab)',
  tokenId: 't1',
}

const LOUNGE = {
  game: 'poker',
  title: 'Poker Lounge',
  use: 'lobby',
  style: 'instrumental, no vocals, lounge jazz, 92 BPM',
  lyrics: '[Instrumental]',
  exclude: 'vocals',
  notes: 'warm',
}

let env: { STUDIO_DB: unknown }

beforeEach(() => {
  env = { STUDIO_DB: migratedTestDatabase() }
})

const app = (permissions: Permission[] = adminPermissions(), actor: StudioActor = AGENT) =>
  new Hono()
    .use('*', async (c, next) => {
      c.set('uid' as never, actor.uid as never)
      c.set('permissions' as never, permissions as never)
      c.set('actor' as never, actor as never)
      await next()
    })
    .route('/', promptRoutes as never)

const send = async (
  method: string,
  path: string,
  body?: unknown,
  options: { permissions?: Permission[]; actor?: StudioActor } = {},
) => {
  const response = await app(options.permissions, options.actor).request(
    path,
    {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    },
    env,
  )
  const json: Record<string, unknown> = await response.json()
  return { status: response.status, json }
}

const create = async (overrides: Record<string, unknown> = {}) => {
  const { status, json } = await send('POST', '/prompts', { ...LOUNGE, ...overrides })
  expect(status).toBe(201)
  return json.prompt as MusicPrompt
}

describe('music prompt routes', () => {
  it('creates a prompt at revision 1, new, with its track name and author', async () => {
    const prompt = await create()

    expect(prompt).toMatchObject({
      game: 'poker',
      title: 'Poker Lounge',
      trackName: 'poker-lounge',
      use: 'lobby',
      revision: 1,
      status: 'new',
      statusRevision: 1,
      updatedBy: AGENT.label,
    })
  })

  it('refuses a draft over a limit, naming the field, and stores nothing', async () => {
    const { status, json } = await send('POST', '/prompts', { ...LOUNGE, style: 'x'.repeat(1001) })

    expect(status).toBe(400)
    expect(json.error).toBe('style is over 1000 characters')
    expect((await send('GET', '/prompts?game=poker')).json.prompts).toEqual([])
  })

  it('refuses a missing or unknown game', async () => {
    expect((await send('POST', '/prompts', { ...LOUNGE, game: '' })).status).toBe(400)
    expect((await send('POST', '/prompts', { ...LOUNGE, game: 'nope' })).json.error).toBe(
      'Unknown game: nope',
    )
    expect((await send('GET', '/prompts')).status).toBe(400)
  })

  it('refuses a second prompt with the same track name in the game', async () => {
    await create()

    const { status, json } = await send('POST', '/prompts', { ...LOUNGE, title: 'poker lounge!' })

    expect(status).toBe(409)
    expect(json.error).toBe('poker already has the track poker-lounge')
  })

  it('lists a game by use, lobby, match, tension, then by title', async () => {
    await create({ title: 'Big Pot', use: 'tension' })
    await create({ title: 'Table Talk', use: 'match' })
    await create({ title: 'Velvet Room', use: 'lobby' })
    await create({ title: 'After Hours', use: 'lobby' })
    const chess = checkMusicPromptDraft({ title: 'Opening', use: 'lobby', style: 'jazz' })
    if (!chess.ok) throw new Error(chess.reason)
    await new MusicPromptRepository(env.STUDIO_DB as D1Database).create('chess', chess.value, 'x')

    const { json } = await send('GET', '/prompts?game=poker')

    expect((json.prompts as MusicPrompt[]).map((prompt) => prompt.title)).toEqual([
      'After Hours',
      'Velvet Room',
      'Table Talk',
      'Big Pot',
    ])
  })

  it('makes an edit the next revision and keeps every earlier one', async () => {
    const prompt = await create()

    const { status, json } = await send(
      'PATCH',
      `/prompts/${prompt.id}`,
      { ...LOUNGE, style: 'lounge jazz, 88 BPM', revision: 1 },
      { actor: WEBBER },
    )

    expect(status).toBe(200)
    expect(json.prompt).toMatchObject({
      style: 'lounge jazz, 88 BPM',
      revision: 2,
      updatedBy: 'Webber',
    })
    const revisions = (await send('GET', `/prompts/${prompt.id}/revisions`)).json
      .revisions as MusicPromptRevision[]
    expect(
      revisions.map(({ revision, style, actorLabel }) => ({ revision, style, actorLabel })),
    ).toEqual([
      { revision: 2, style: 'lounge jazz, 88 BPM', actorLabel: 'Webber' },
      { revision: 1, style: LOUNGE.style, actorLabel: AGENT.label },
    ])
  })

  it('writes nothing for an edit that changes nothing', async () => {
    const prompt = await create()

    const { json } = await send('PATCH', `/prompts/${prompt.id}`, { ...LOUNGE, revision: 1 })

    expect(json).toMatchObject({ changed: false, prompt: { revision: 1 } })
    expect((await send('GET', `/prompts/${prompt.id}/revisions`)).json.revisions).toHaveLength(1)
  })

  it('refuses an edit started from an older revision, so no one overwrites silently', async () => {
    const prompt = await create()
    await send('PATCH', `/prompts/${prompt.id}`, { ...LOUNGE, notes: 'first', revision: 1 })

    const { status, json } = await send('PATCH', `/prompts/${prompt.id}`, {
      ...LOUNGE,
      notes: 'second',
      revision: 1,
    })

    expect(status).toBe(409)
    expect(json).toMatchObject({ error: 'Edited elsewhere: reload', revision: 2 })
  })

  it('refuses an edit whose title takes another prompt’s track name', async () => {
    await create({ title: 'Big Pot', use: 'tension' })
    const prompt = await create()

    const { status } = await send('PATCH', `/prompts/${prompt.id}`, {
      ...LOUNGE,
      title: 'Big pot',
      revision: 1,
    })

    expect(status).toBe(409)
  })

  it('lets an edit keep its own track name with another spelling', async () => {
    const prompt = await create()

    const { status, json } = await send('PATCH', `/prompts/${prompt.id}`, {
      ...LOUNGE,
      title: 'Poker  Lounge',
      revision: 1,
    })

    expect(status).toBe(200)
    expect(json.prompt).toMatchObject({ title: 'Poker  Lounge', revision: 2 })
  })

  it('sets a status at the current revision, and any status can be set back', async () => {
    const prompt = await create()
    await send('PATCH', `/prompts/${prompt.id}`, { ...LOUNGE, notes: 'n', revision: 1 })

    const used = await send(
      'POST',
      `/prompts/${prompt.id}/status`,
      { status: 'used' },
      { actor: WEBBER },
    )
    const back = await send('POST', `/prompts/${prompt.id}/status`, { status: 'new' })

    expect(used.json.prompt).toMatchObject({ status: 'used', statusRevision: 2, revision: 2 })
    expect(back.json.prompt).toMatchObject({ status: 'new' })
  })

  it('refuses a status that is not new, copied, used or uploaded', async () => {
    const prompt = await create()

    const { status, json } = await send('POST', `/prompts/${prompt.id}/status`, { status: 'done' })

    expect(status).toBe(400)
    expect(json.error).toBe('status is new, copied, used or uploaded')
  })

  it('deletes a prompt with its revisions', async () => {
    const prompt = await create()

    expect((await send('DELETE', `/prompts/${prompt.id}`)).json).toEqual({ deleted: prompt.id })
    expect((await send('GET', '/prompts?game=poker')).json.prompts).toEqual([])
    expect((await send('GET', `/prompts/${prompt.id}/revisions`)).status).toBe(404)
    await create()
  })

  it.each([
    ['PATCH', '', { ...LOUNGE, revision: 1 }],
    ['POST', '/status', { status: 'used' }],
    ['GET', '/revisions', undefined],
    ['DELETE', '', undefined],
  ] as const)('answers 404 for %s on an unknown prompt%s', async (method, suffix, body) => {
    expect((await send(method, `/prompts/missing${suffix}`, body)).status).toBe(404)
  })

  it.each([
    ['PATCH', '', { ...LOUNGE, revision: 1 }],
    ['POST', '/status', { status: 'used' }],
    ['GET', '/revisions', undefined],
    ['DELETE', '', undefined],
  ] as const)('answers 403 for %s%s on another game’s prompt', async (method, suffix, body) => {
    const prompt = await create()

    const { status } = await send(method, `/prompts/${prompt.id}${suffix}`, body, {
      permissions: creatorPermissions('chess'),
    })

    expect(status).toBe(403)
  })

  it('answers 403 when listing or creating for a game the caller may not author', async () => {
    const options = { permissions: creatorPermissions('chess') }
    expect((await send('GET', '/prompts?game=poker', undefined, options)).status).toBe(403)
    expect((await send('POST', '/prompts', LOUNGE, options)).status).toBe(403)
  })

  it('refuses prompts for a game whose studio has no Music prompts tab', async () => {
    const { status, json } = await send('POST', '/prompts', { ...LOUNGE, game: 'chess' })

    expect(status).toBe(400)
    expect(json.error).toBe(
      'Chess has no Music prompts tab in the studio; add musicPrompts to its studioTools',
    )
  })
})
