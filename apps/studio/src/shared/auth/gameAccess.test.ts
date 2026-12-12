import type { Permission } from '../kernel'
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { authorableRow } from './gameAccess'
import { creatorPermissions } from './permissionFixtures'

type Row = { readonly id: string; readonly game: string }

const ROWS: Readonly<Record<string, Row>> = { 'job-1': { id: 'job-1', game: 'bonaken' } }

function makeApp(permissions: Permission[]) {
  return new Hono()
    .use('*', async (c, next) => {
      c.set('uid' as never, 'caller-uid' as never)
      c.set('permissions' as never, permissions as never)
      await next()
    })
    .get('/rows/:id', (c) => {
      const found = authorableRow(c as never, ROWS[c.req.param('id')], 'Row not found')
      if (found.refusal) return found.refusal
      return c.json({ row: found.row })
    })
}

describe('authorableRow', () => {
  it('hands over the row when the caller may author its game', async () => {
    const response = await makeApp(creatorPermissions('bonaken')).request('/rows/job-1')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ row: ROWS['job-1'] })
  })

  it('answers 404 with the missing message when there is no row', async () => {
    const response = await makeApp(creatorPermissions('bonaken')).request('/rows/job-2')

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'Row not found' })
  })

  it('answers 403 when the caller may not author the row game', async () => {
    const response = await makeApp(creatorPermissions('sudoku')).request('/rows/job-1')

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({
      error: 'No creator role on this game',
      gameId: 'bonaken',
    })
  })

  it('answers 404 for a missing row, whatever the caller may author', async () => {
    const response = await makeApp(creatorPermissions('sudoku')).request('/rows/job-2')

    expect(response.status).toBe(404)
  })
})
