// Rules: docs/specs/008-brainstorm/brainstorming.md, Words; docs/specs/003-system-architecture/public-api.md, Words.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { database } from '../../../server/db/database'
import { WORD_CALLS_PER_MINUTE } from '../../../shared/brainstorm/limits'
import { Result } from '../../../shared/kernel'
import { aPlayerUid } from '../../../shared/kernel/testing'
import { installTelemetrySink, type TelemetrySinkHandle } from '../../../test/telemetrySink'
import { runaInTests, type Told } from '../../../test/worker/runa'
import {
  OWNER_EMAIL,
  startMemoryStudio,
  type StudioWorker,
} from '../../../test/worker/studioWorker'
import { AskWords, wordsDependenciesOf } from './askWords'
import { WordsTasks } from './wordsTasks'

let studio: StudioWorker
let telemetry: TelemetrySinkHandle
let owner: string
let write: (told: Told) => string | null | { readonly refused: string }
const runa = runaInTests((told) => write(told))

const question = {
  call: 'harbour names',
  about: 'Harbour Lights',
  messages: [{ role: 'user' as const, content: 'Name a harbour.' }],
  maxCharacters: 200,
  read: (answer: string) => Result.ok(answer),
  fixed: () => 'Fixed Haven',
}
const ask = (uid = owner, change: object = {}) =>
  AskWords.ask(wordsDependenciesOf(studio.env), aPlayerUid(uid), { ...question, ...change })

const ordered = (id: string) => ({ ...question, id })
const order = (...ids: string[]) => AskWords.order(studio.env, owner, ids.map(ordered))
const statesOf = async (ids: string[]) =>
  (await WordsTasks.read(database(studio.env.STUDIO_DB), ids)).map(({ state }) => state)

beforeAll(async () => {
  telemetry = installTelemetrySink()
  studio = await startMemoryStudio(runa.env)
  runa.knows((path, init) => studio.request(path, init))
  await studio.signIn(OWNER_EMAIL)
  const row = await studio.env.STUDIO_DB.prepare(`SELECT id FROM user WHERE role = 'owner'`).first<{
    id: string
  }>()
  owner = row?.id ?? ''
})
beforeEach(async () => {
  await studio.env.STUDIO_DB.prepare('DELETE FROM wordsTask').run()
  runa.told.length = 0
  runa.goAway(false)
  write = () => 'Lantern Quay'
})
afterEach(() => vi.useRealTimers())
afterAll(async () => {
  telemetry.uninstall()
  await studio.dispose()
})

describe('words that somebody waits for', () => {
  it('come back from Runa, who is told what they are for and how long it may take', async () => {
    expect(await ask()).toEqual(Result.ok('Lantern Quay'))
    expect(runa.told).toHaveLength(1)
    expect(runa.told[0]).toMatchObject({
      call: 'harbour names',
      about: 'Harbour Lights',
      messages: question.messages,
      maxCharacters: 200,
      until: expect.any(String) as string,
      answerTo: expect.stringMatching(/\/api\/v1\/words\/tasks\/[^/]+\/answer$/u) as string,
    })
  })

  it('are given up when their time is over, and an answer after that is taken from nobody', async () => {
    write = () => null
    expect(await ask(owner, { waitMs: 30 })).toMatchObject({ violation: { code: 'wordsAway' } })
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect((await runa.bring(runa.told[0]!, { answer: 'Too late' })).status).toBe(410)
  })

  it('are given up at once when Runa gives them up, or her relay is away', async () => {
    write = () => ({ refused: 'signed out' })
    expect(await ask()).toMatchObject({ violation: { code: 'wordsAway' } })
    runa.goAway(true)
    expect(await ask()).toMatchObject({ violation: { code: 'wordsAway' } })
  })

  it('are written for the owner alone', async () => {
    expect(await ask('somebody-else')).toMatchObject({ violation: { code: 'wordsNotYours' } })
    expect(runa.told).toEqual([])
  })

  it('count each other when they are asked for at once', async () => {
    const asked = await Promise.all(Array.from({ length: WORD_CALLS_PER_MINUTE + 2 }, () => ask()))
    const refused = asked.flatMap((one) => (one.ok ? [] : [one.violation.code]))
    expect(refused).toEqual(['wordsTooFast', 'wordsTooFast'])
  })
})

describe('words that a step comes back for', () => {
  it('are ordered once, however often the step is taken', async () => {
    write = () => null
    await order('one', 'two')
    const again = await order('one', 'two')
    expect(runa.told.map(({ id }) => id).toSorted()).toEqual(['one', 'two'])
    expect(runa.told[0]?.until).toBeNull()
    expect(again.ok && again.value.map(({ state }) => state)).toEqual(['waiting', 'waiting'])
  })

  it('are told of again by the clock when the relay did not take them', async () => {
    runa.goAway(true)
    await order('one')
    runa.goAway(false)
    await AskWords.tellAgain(studio.env, new Date())
    await AskWords.tellAgain(studio.env, new Date())
    expect(runa.told.map(({ id }) => id)).toEqual(['one'])
    expect(await statesOf(['one'])).toEqual(['answered'])
  })
})

describe('an answer', () => {
  beforeEach(async () => {
    write = () => null
    await order('one', 'two')
  })
  const bring = async (body: object, key?: string) =>
    (
      await runa.bring(
        runa.told.find(({ id }) => id === 'one')!,
        body,
        key,
      )
    ).status

  it('is taken once', async () => {
    expect(await bring({ answer: 'Lantern Quay' })).toBe(200)
    expect(await bring({ answer: 'Another' })).toBe(409)
  })

  it('needs the key of its own task', async () => {
    const other = runa.told.find(({ id }) => id === 'two')!
    expect(await bring({ answer: 'x' }, other.key)).toBe(401)
    expect(await bring({ answer: 'x' }, 'no key at all!')).toBe(401)
    expect(await statesOf(['one'])).toEqual(['waiting'])
  })

  it('has to be words or a reason, and for a task there is', async () => {
    expect(await bring({ words: 'x' })).toBe(400)
    await studio.env.STUDIO_DB.prepare('DELETE FROM wordsTask').run()
    expect(await bring({ answer: 'x' })).toBe(404)
  })
})
