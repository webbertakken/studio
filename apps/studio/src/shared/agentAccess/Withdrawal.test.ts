import { describe, expect, it } from 'vitest'
import type { PlayerUid } from '../kernel'
import { aPlayerUid } from '../kernel/testing'
import type { StudioActor } from './StudioActor'
import { Withdrawal } from './Withdrawal'

const person = (uid: PlayerUid): StudioActor => ({ kind: 'person', uid, label: 'P', tokenId: null })
const agent: StudioActor = { kind: 'agent', uid: aPlayerUid('owner'), label: 'A', tokenId: 't' }
const asMember = (actor: StudioActor) => ({ actor, role: 'member' as const })
const asOwner = (actor: StudioActor) => ({ actor, role: 'owner' as const })

describe('Withdrawal.ofStatusChange', () => {
  it.each([
    ['live', 'retired', 'retire'],
    ['draft', 'retired', 'retire'],
    ['discarded', 'retired', 'retire'],
    ['flagged', 'discarded', 'discard'],
    ['testing', 'inReview', 'demote'],
    ['live', 'inReview', 'demote'],
    ['testing', 'flagged', 'flag'],
    ['live', 'flagged', 'flag'],
    ['retired', 'archived', 'archive'],
  ] as const)('%s -> %s is a %s', (from, to, withdrawal) => {
    expect(Withdrawal.ofStatusChange(from, to)).toBe(withdrawal)
  })

  it.each([
    ['draft', 'inReview'],
    ['inReview', 'draft'],
    ['inReview', 'testing'],
    ['testing', 'live'],
    ['discarded', 'testing'],
    ['discarded', 'draft'],
    ['flagged', 'live'],
    ['retired', 'draft'],
    ['archived', 'draft'],
  ] as const)('%s -> %s is no withdrawal', (from, to) => {
    expect(Withdrawal.ofStatusChange(from, to)).toBeNull()
  })
})

describe('Withdrawal.missingReason', () => {
  it('asks every actor but the owner in person for a reason', () => {
    expect(Withdrawal.missingReason(asOwner(person(aPlayerUid('owner'))), 'retire', null)).toBe(
      false,
    )
    expect(Withdrawal.missingReason(asMember(person(aPlayerUid('u2'))), 'retire', null)).toBe(true)
    expect(Withdrawal.missingReason(asOwner(agent), 'retire', null)).toBe(true)
    expect(Withdrawal.missingReason(asOwner(agent), 'retire', 'why')).toBe(false)
  })

  it('asks nothing when the change is no withdrawal', () => {
    expect(Withdrawal.missingReason(asMember(agent), null, null)).toBe(false)
  })
})
