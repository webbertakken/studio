import { aPlayerUid } from '../kernel/testing'
import { describe, expect, it } from 'vitest'
import { RotationExit } from './RotationExit'
import type { StudioActor, StudioActorKind } from './StudioActor'

const actor = (kind: StudioActorKind): StudioActor => ({
  kind,
  uid: aPlayerUid('u1'),
  label: 'L',
  tokenId: null,
})

describe('RotationExit.refused', () => {
  it('refuses an agent taking a set out of rotation', () => {
    for (const from of ['live', 'testing'] as const) {
      expect(RotationExit.refused(actor('agent'), from, 'retired')).toBe(true)
      expect(RotationExit.refused(actor('agent'), from, 'inReview')).toBe(true)
      expect(RotationExit.refused(actor('agent'), from, 'discarded')).toBe(true)
      expect(RotationExit.refused(actor('agent'), from, 'flagged')).toBe(true)
    }
  })

  it.each(['person', 'system'] as const)('lets a %s take a set out of rotation', (kind) => {
    expect(RotationExit.refused(actor(kind), 'live', 'retired')).toBe(false)
    expect(RotationExit.refused(actor(kind), 'testing', 'discarded')).toBe(false)
    expect(RotationExit.refused(actor(kind), 'live', 'flagged')).toBe(false)
  })

  it('refuses nothing that does not start in rotation', () => {
    expect(RotationExit.refused(actor('agent'), 'inReview', 'retired')).toBe(false)
    expect(RotationExit.refused(actor('agent'), 'draft', 'inReview')).toBe(false)
    expect(RotationExit.refused(actor('agent'), 'retired', 'testing')).toBe(false)
  })

  it('treats a move that stays in rotation as no exit', () => {
    expect(RotationExit.refused(actor('agent'), 'testing', 'live')).toBe(false)
    expect(RotationExit.refused(actor('agent'), 'live', 'live')).toBe(false)
  })
})
