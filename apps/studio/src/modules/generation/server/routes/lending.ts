/**
 * Lending a processor (worker-pool.md, Lending): the studio's owner says which machine lends to
 * which, and the studio joins the connections of those two alone.
 */
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { requireStudioAdmin } from '../../../../server/auth/adminAccess'
import { studioWorkers } from '../../../../server/db/graphicsSchema'
import { bodyFields } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { enterRoad, leaveRoad } from '../lending/roadClient'
import type { GraphicsApp, WorkerApp } from '../types'
import { requireLendingPass } from '../workerAuth'

export const lendingAdminRoutes = new Hono<GraphicsApp>()
  // PUT /workers/:id/lending — which machine it may lend to: the studio's owner says it, no agent.
  .put('/workers/:id/lending', requireStudioAdmin, async (c) => {
    const id = c.req.param('id')
    const { mayLendTo } = await bodyFields(c.req)
    if (mayLendTo !== null && (typeof mayLendTo !== 'string' || mayLendTo === id)) {
      return c.json({ error: 'mayLendTo is another machine, or null for none' }, 400)
    }
    const database = c.get('database')
    const machineOf = (worker: string) =>
      database
        .select({ machineName: studioWorkers.machineName, mayLendTo: studioWorkers.mayLendTo })
        .from(studioWorkers)
        .where(eq(studioWorkers.id, worker))
        .get()
    const [lender, main] = await Promise.all([
      machineOf(id),
      mayLendTo === null ? undefined : machineOf(mayLendTo),
    ])
    if (!lender || (mayLendTo !== null && !main)) return c.json({ error: 'worker not found' }, 404)
    await database.update(studioWorkers).set({ mayLendTo }).where(eq(studioWorkers.id, id)).run()
    if (lender.mayLendTo !== null && lender.mayLendTo !== mayLendTo) {
      await leaveRoad(c.env.LENDING_ROAD, lender.mayLendTo, id)
    }
    await c.get('auditLog').record({
      actor: c.get('actor'),
      action: 'workerMayLend',
      target: `worker:${id}`,
      detail: { machineName: lender.machineName, lendsTo: main?.machineName ?? null },
    })
    c.set('audited', true)
    telemetry.trace('lending', 'the owner said whom a machine may lend to', {
      workerId: id,
      mayLend: mayLendTo !== null,
    })
    return c.json({ ok: true, mayLendTo })
  })

export const lendingRoadRoutes = new Hono<WorkerApp>()
  // GET /workers/:id/lending/lend — one connection of a lender to the machine it lends to.
  .get('/workers/:id/lending/lend', requireLendingPass, async (c) => {
    if (c.req.header('Upgrade') !== 'websocket') {
      return c.json({ error: 'expected websocket upgrade' }, 400)
    }
    const lender = c.get('workerId')
    const row = await c
      .get('database')
      .select({ mayLendTo: studioWorkers.mayLendTo })
      .from(studioWorkers)
      .where(eq(studioWorkers.id, lender))
      .get()
    if (!row?.mayLendTo) {
      telemetry.trace('lending', 'a machine that may not lend was turned away', { lender })
      return c.json(
        { error: 'The owner of the studio has not let this machine lend yet', code: 'not-allowed' },
        403,
      )
    }
    return enterRoad(c.env.LENDING_ROAD, row.mayLendTo, lender, 'lend')
  })
  // GET /workers/:id/lending/main[/:connection] — the machine that is lent to: it waits here, and
  // comes for each connection that it is told of.
  .get('/workers/:id/lending/main/:connection?', requireLendingPass, async (c) => {
    if (c.req.header('Upgrade') !== 'websocket') {
      return c.json({ error: 'expected websocket upgrade' }, 400)
    }
    const main = c.get('workerId')
    const lender = await c
      .get('database')
      .select({ id: studioWorkers.id })
      .from(studioWorkers)
      .where(eq(studioWorkers.mayLendTo, main))
      .limit(1)
      .get()
    if (!lender) {
      telemetry.trace('lending', 'a machine that nobody lends to was turned away', { main })
      return c.json({ error: 'No machine lends to this one', code: 'nobody-lends' }, 403)
    }
    const connection = c.req.param('connection')
    return enterRoad(
      c.env.LENDING_ROAD,
      main,
      main,
      connection === undefined ? 'main' : `main/${connection}`,
    )
  })
