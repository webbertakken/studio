import { describe, expect, it } from 'vitest'
import { makeStudioTestD1 } from '../../modules/generation/server/routes/test/registryTestDatabase'
import type { StudioActor } from '../../shared/agentAccess'
import { objectContaining, aPlayerUid } from '../../shared/kernel/testing'
import { installTelemetrySink } from '../../test/telemetrySink'
import { createStudioDatabase } from '../db/studioClient'
import { StudioAuditLog } from './studioAuditLog'

const agent: StudioActor = {
  kind: 'agent',
  uid: aPlayerUid('u1'),
  label: 'agent-cli (on behalf of 1)',
  tokenId: 't1',
}
const person: StudioActor = {
  kind: 'person',
  uid: aPlayerUid('u1'),
  label: 'Webber',
  tokenId: null,
}

const clock = () => {
  let tick = 0
  return () => new Date(Date.UTC(2026, 9, 4, 12, 0, tick++)).toISOString()
}

const makeLog = () => new StudioAuditLog(createStudioDatabase(makeStudioTestD1()), clock())

describe('StudioAuditLog', () => {
  it('records an entry and reads it back by target, newest first', async () => {
    const log = makeLog()
    await log.record({
      actor: person,
      action: 'modelRoleOverrideChanged',
      target: 's1',
      detail: { from: 'lama', to: 'flux-3', reason: null },
    })
    await log.record({
      actor: agent,
      action: 'modelRoleDefaultChanged',
      target: 's1',
      detail: { from: 'lama', to: 'flux-3', reason: 'halo' },
    })
    await log.record({ actor: agent, action: 'modelRoleDefaultChanged', target: 's2' })

    const entries = await log.forTarget('s1')

    expect(entries.map((entry) => entry.action)).toEqual([
      'modelRoleDefaultChanged',
      'modelRoleOverrideChanged',
    ])
    expect(entries[0]).toMatchObject({
      actorKind: 'agent',
      actorLabel: 'agent-cli (on behalf of 1)',
      tokenId: 't1',
      target: 's1',
      detail: { from: 'lama', to: 'flux-3', reason: 'halo' },
    })
    expect(entries[0]).not.toHaveProperty('actorUid')
  })

  it('reads the latest entries of some actor kinds', async () => {
    const log = makeLog()
    await log.record({ actor: person, action: 'modelRoleDefaultChanged', target: 's1' })
    await log.record({
      actor: agent,
      action: 'agentRequest',
      target: 'POST /x',
      detail: { status: 200 },
    })

    const entries = await log.latest({ actorKinds: ['agent'] })

    expect(entries.map((entry) => entry.target)).toEqual(['POST /x'])
  })

  it('bounds a read to 50 entries', async () => {
    const log = makeLog()
    for (let index = 0; index < 55; index += 1) {
      await log.record({ actor: agent, action: 'agentRequest', target: 'same' })
    }
    expect(await log.forTarget('same', 500)).toHaveLength(50)
    expect(await log.latest({ limit: 2 })).toHaveLength(2)
  })

  it('reports a lost entry as an incident and never throws', async () => {
    const sink = installTelemetrySink()
    const broken = {
      insert: () => {
        throw new Error('D1 down')
      },
    } as unknown as ConstructorParameters<typeof StudioAuditLog>[0]

    await new StudioAuditLog(broken).record({ actor: agent, action: 'agentRequest', target: 'x' })

    expect(sink.entries).toContainEqual(
      objectContaining({
        channel: 'incident',
        scope: 'audit',
        message: 'audit entry lost',
      }),
    )
    sink.uninstall()
  })
})
