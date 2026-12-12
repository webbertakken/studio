import { describe, expect, it } from 'vitest'
import { aPlayerUid } from '../kernel/testing'
import { uidHash } from './secrets'
import { StudioActor } from './StudioActor'

describe('StudioActor.person', () => {
  it('makes a person of a verified operator, labelled by name', async () => {
    const actor = await StudioActor.person({
      uid: aPlayerUid('u1'),
      name: 'Webber',
      email: 'w@x.dev',
    })
    expect(actor).toEqual({ kind: 'person', uid: 'u1', label: 'Webber', tokenId: null })
  })

  it('falls back to the email, then the uid hash', async () => {
    const byEmail = await StudioActor.person({ uid: aPlayerUid('u1'), name: '', email: 'w@x.dev' })
    expect(byEmail.label).toBe('w@x.dev')
    const byHash = await StudioActor.person({ uid: aPlayerUid('u1'), name: '', email: null })
    expect(byHash.label).toBe(await uidHash(aPlayerUid('u1')))
  })
})

describe('StudioActor.agent', () => {
  it('labels the agent on behalf of the uid hash', async () => {
    const actor = await StudioActor.agent({
      uid: aPlayerUid('u1'),
      label: 'agent-cli',
      tokenId: 't1',
    })
    expect(actor).toEqual({
      kind: 'agent',
      uid: 'u1',
      label: `agent-cli (on behalf of ${await uidHash(aPlayerUid('u1'))})`,
      tokenId: 't1',
    })
  })
})

describe('StudioActor.isOwnerInPerson', () => {
  it('holds only for the owner role acting as a person', async () => {
    const owner = await StudioActor.person({
      uid: aPlayerUid('owner'),
      name: 'Webber',
      email: null,
    })
    const ownerAgent = await StudioActor.agent({
      uid: aPlayerUid('owner'),
      label: 'agent-cli',
      tokenId: 't',
    })
    const someone = await StudioActor.person({
      uid: aPlayerUid('u2'),
      name: 'Someone',
      email: null,
    })
    expect(StudioActor.isOwnerInPerson(owner, 'owner')).toBe(true)
    expect(StudioActor.isOwnerInPerson(ownerAgent, 'owner')).toBe(false)
    expect(StudioActor.isOwnerInPerson(someone, 'member')).toBe(false)
  })
})

describe('StudioActor.ratingPipeline', () => {
  it('is the system, never the owner in person', () => {
    expect(StudioActor.ratingPipeline).toMatchObject({ kind: 'system', label: 'rating pipeline' })
    expect(StudioActor.isOwnerInPerson(StudioActor.ratingPipeline, 'owner')).toBe(false)
  })
})

describe('StudioActor.ratingScreen', () => {
  it('is a person, named for the rating screen', async () => {
    const actor = await StudioActor.ratingScreen(aPlayerUid('owner'))
    expect(actor.kind).toBe('person')
    expect(actor.label).toBe(`rating screen (on behalf of ${await uidHash(aPlayerUid('owner'))})`)
  })
})
