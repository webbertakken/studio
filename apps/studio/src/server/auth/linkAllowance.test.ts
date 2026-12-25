// Rules: architecture.md (Sign-in link by e-mail).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type StudioWorker, startStudioWorker } from '../../test/worker/studioWorker'
import { type Database, database } from '../db/database'
import { LINKS_PER_DAY, LINKS_PER_MINUTE, LinkAllowance, type LinkDecision } from './linkAllowance'

const NOON = Date.parse('2026-12-20T12:00:00Z')
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const at = (ms: number) => new Date(NOON + ms)

let studio: StudioWorker
let db: Database

beforeAll(async () => {
  studio = await startStudioWorker()
  db = database(studio.env.STUDIO_DB)
})
afterAll(() => studio.dispose())

/** Takes `count` links for an e-mail, one every five minutes from noon. */
const takeSpaced = async (email: string, count: number) => {
  const taken: LinkDecision[] = []
  for (let index = 0; index < count; index += 1)
    taken.push(await LinkAllowance.take(db, email, at(index * 5 * MINUTE)))
  return taken
}

describe('the links one e-mail may be mailed', () => {
  it('are enough for someone who asks five times', async () => {
    expect(await takeSpaced('clumsy@studio.test', 5)).toEqual(Array(5).fill('allowed'))
  })

  it('end at the most of a minute, and go on a minute later', async () => {
    const email = 'fast@studio.test'
    const taken: LinkDecision[] = []
    for (let index = 0; index <= LINKS_PER_MINUTE; index += 1)
      taken.push(await LinkAllowance.take(db, email, at(index)))
    expect(taken.pop()).toBe('minute')
    expect(taken).toEqual(Array(LINKS_PER_MINUTE).fill('allowed'))
    expect(await LinkAllowance.take(db, email, at(MINUTE + 10))).toBe('allowed')
  })

  it('end at the most of a day, for that e-mail alone, and go on a day later', async () => {
    const email = 'many@studio.test'
    await takeSpaced(email, LINKS_PER_DAY)
    expect(await LinkAllowance.take(db, email, at(23 * HOUR))).toBe('day')
    expect(await LinkAllowance.take(db, 'other@studio.test', at(23 * HOUR))).toBe('allowed')
    expect(await LinkAllowance.take(db, email, at(24 * HOUR + 1))).toBe('allowed')
  })

  it('stay under the most of a day when two ask at the same moment', async () => {
    const email = 'twice@studio.test'
    await takeSpaced(email, LINKS_PER_DAY - 1)
    const both = await Promise.all([
      LinkAllowance.take(db, email, at(2 * HOUR)),
      LinkAllowance.take(db, email, at(2 * HOUR)),
    ])
    expect(both.toSorted()).toEqual(['allowed', 'day'])
  })
})
