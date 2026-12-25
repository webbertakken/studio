// Rules: docs/specs/010-audition/audition.md, The push.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { wavOf } from '../../../server/test/mediaBytes'
import type { OpenGame, Pulled, PushLook } from '../../../shared/audition/auditionApi'
import { bentSamples } from '../../../shared/audition/ear/bend'
import { Wav } from '../../../shared/audition/ear/wav'
import { docks, harbour, lamp, storm } from '../../../shared/audition/harbourLights.fixture'
import {
  OWNER_EMAIL,
  type StudioWorker,
  startStudioWorker,
} from '../../../test/worker/studioWorker'
import { auditionOf, PICTURE, pushOf } from './auditionGame.fixture'

let studio: StudioWorker
let owner: { cookie: string }
let audition: ReturnType<typeof auditionOf>
let game: string
let key: string

beforeAll(async () => {
  studio = await startStudioWorker()
  owner = { cookie: await studio.signIn(OWNER_EMAIL) }
  audition = auditionOf(studio)
})

afterAll(async () => {
  await studio.dispose()
})

beforeEach(async () => {
  const added = await audition.add(owner.cookie)
  game = added.game.id
  key = added.key
})

const opened = async (): Promise<OpenGame> =>
  audition.answerOf<OpenGame>(await audition.call(`/games/${game}`, owner), 200)

const refusalOf = async (response: Response) => ({
  status: response.status,
  ...(await response.json<{ error: string; code: string }>()),
})

describe('a push', () => {
  it('says what it would change and which files it needs, and changes nothing by looking', async () => {
    const body = await pushOf()
    const looked = await audition.answerOf<PushLook>(
      await audition.byKey(key, 'POST', '/push/look', body),
      200,
    )
    expect(looked.missing).toEqual(Object.values(body.files))
    expect(looked.says).toEqual([
      '4 new moments: A boat docks, A lamp is lit, The harbour at night, The storm',
      '2 new lines',
      '1 new or changed file',
    ])
    expect(await opened()).toMatchObject({ game: { pushedAt: null }, sheet: null })
  })

  it('refuses a sheet whose files are not there yet, and takes it once they are', async () => {
    const body = await pushOf()
    const early = await refusalOf(await audition.byKey(key, 'POST', '/push', body))
    expect(early).toMatchObject({ status: 409, code: 'files_missing' })
    await audition.push(key)
    expect(await opened()).toMatchObject({
      game: { name: 'Harbour Lights', may: 'owns' },
      sheet: { id: 'harbour-lights' },
      files: body.files,
    })
    const again = await audition.byKey(key, 'POST', '/push/look', body)
    expect(await again.json()).toEqual({ says: [], missing: [] })
  })

  it('names every fault of a sheet, and leaves the one before in place', async () => {
    await audition.push(key)
    const body = await pushOf({ about: '', moments: [{ ...docks, group: 'dawn' }] })
    const refused = await refusalOf(await audition.byKey(key, 'POST', '/push', body))
    expect(refused).toMatchObject({ status: 422, code: 'invalid_sheet' })
    expect(refused.error).toMatch(/^about: /)
    const unmapped = await audition.byKey(key, 'POST', '/push', { ...body, files: {} })
    expect(unmapped.status).toBe(422)
    expect((await opened()).sheet?.moments).toHaveLength(4)
  })

  it('names a picture that the sheet has and the push leaves out', async () => {
    const { sheet } = await pushOf()
    expect(
      await refusalOf(await audition.byKey(key, 'POST', '/push/look', { sheet, files: {} })),
    ).toMatchObject({ status: 422, error: 'files: no pictures/docks.webp' })
  })

  it('refuses the sheet of another game, a key of no game, and what is no push', async () => {
    await audition.push(key)
    const other = await pushOf({ id: 'night-train' })
    expect(await refusalOf(await audition.byKey(key, 'POST', '/push', other))).toMatchObject({
      status: 409,
      error: 'This key is for harbour-lights, not night-train',
    })
    for (const wrong of ['sgk_wrong', 'nothing'])
      expect(await refusalOf(await audition.byKey(wrong, 'GET', '/pull'))).toMatchObject({
        status: 401,
        code: 'bad_key',
      })
    expect((await audition.byKey(key, 'POST', '/push', { sheet: {} })).status).toBe(400)
    const words = await audition.call('/push', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
      body: 'a sheet',
    })
    expect(words.status).toBe(400)
  })

  it('refuses a file that is not what its name says', async () => {
    const [name = ''] = Object.values((await pushOf()).files)
    const other = new TextEncoder().encode('RIFF0000WEBPanother').buffer
    expect((await audition.sendFile(key, name, other)).status).toBe(400)
    expect((await audition.sendFile(key, 'docks.webp', PICTURE)).status).toBe(400)
    expect((await audition.sendFile(key, name.replace('webp', 'exe'), PICTURE)).status).toBe(415)
  })

  it('ends the old key with a new one', async () => {
    const answer = await audition.call(`/games/${game}/key`, { method: 'POST', ...owner })
    const { key: fresh } = await audition.answerOf<{ key: string }>(answer, 201)
    expect((await audition.byKey(key, 'GET', '/pull')).status).toBe(401)
    expect((await audition.byKey(fresh, 'GET', '/pull')).status).toBe(200)
  })
})

describe('what was chosen, after a push', () => {
  const small = { ...lamp, id: 'lamp.small', was: ['lamp.lit'] }
  const large = { ...lamp, id: 'lamp.large', was: ['lamp.lit'] }

  const chosenAt = async (moment: string, files: string[]) => {
    const answer = await audition.choose(game, owner, moment, { files })
    return audition.answerOf(answer, 200)
  }

  it('follows a renamed moment, with its sounds', async () => {
    await audition.push(key)
    const file = await audition.make(game, owner, { moment: 'lamp.lit' })
    await chosenAt('lamp.lit', [file])
    const renamed = { ...lamp, id: 'lantern.lit', was: ['lamp.lit'] }
    const { says } = await audition.push(key, { moments: [docks, renamed, harbour, storm] })
    expect(says).toEqual(['A lamp is lit: lamp.lit is called lantern.lit now; its choice stays'])
    const { takes, sounds } = await opened()
    expect(Object.keys(takes)).toEqual(['lantern.lit'])
    expect(sounds).toMatchObject({ 'lantern.lit': { settled: true, pool: [{ take: file }] } })
  })

  it('wins over a choice that was set aside under its new name', async () => {
    await audition.push(key)
    const [old, own] = [
      await audition.make(game, owner, { moment: 'lamp.lit', place: 1 }),
      await audition.make(game, owner, { moment: 'boat.docks', place: 2 }),
    ]
    await chosenAt('lamp.lit', [old])
    await chosenAt('boat.docks', [own])
    await audition.push(key, { moments: [docks, harbour, storm] })
    const moored = { ...docks, id: 'lamp.lit', was: ['boat.docks'] }
    await audition.push(key, { moments: [moored, harbour, storm] })
    const { takes, sounds } = await opened()
    expect(Object.keys(takes)).toEqual(['lamp.lit'])
    expect(takes['lamp.lit']?.map(({ file }) => file)).toEqual([old, own])
    expect(sounds).toMatchObject({ 'lamp.lit': { settled: true, pool: [{ take: own }] } })
    expect(Object.keys(sounds)).toEqual(['lamp.lit'])
  })

  it('goes into both halves of a split moment, each open again', async () => {
    await audition.push(key)
    const file = await audition.make(game, owner, { moment: 'lamp.lit' })
    await chosenAt('lamp.lit', [file])
    await audition.push(key, { moments: [docks, small, large, harbour, storm] })
    const { takes, sounds } = await opened()
    for (const half of ['lamp.small', 'lamp.large']) {
      expect(takes[half]).toMatchObject([{ file }])
      expect(sounds[half]).toMatchObject({ settled: false, pool: [{ take: file }] })
    }
  })

  it('stands together where two moments became one, a sound of both once', async () => {
    await audition.push(key, { moments: [docks, small, large, harbour, storm] })
    const [one, other] = [
      await audition.make(game, owner, { moment: 'lamp.small', place: 1 }),
      await audition.make(game, owner, { moment: 'lamp.large', place: 2 }),
    ]
    await chosenAt('lamp.small', [one])
    await chosenAt('lamp.large', [other])
    const joined = { ...lamp, was: ['lamp.small', 'lamp.large'] }
    await audition.push(key, { moments: [docks, joined, harbour, storm] })
    const { takes, sounds } = await opened()
    expect(takes['lamp.lit']?.map(({ file, place }) => [file, place])).toEqual([
      [one, 1],
      [other, 32],
    ])
    expect(sounds['lamp.lit']).toMatchObject({
      settled: false,
      pool: [{ take: one }, { take: other }],
    })
  })

  it('is set aside with a moment that is gone, and comes back with it', async () => {
    await audition.push(key)
    const file = await audition.make(game, owner, { moment: 'lamp.lit' })
    await chosenAt('lamp.lit', [file])
    const { says } = await audition.push(key, { moments: [docks, harbour, storm] })
    expect(says).toEqual(['1 moment set aside with what was chosen: A lamp is lit'])
    await audition.push(key)
    expect((await opened()).sounds).toMatchObject({
      'lamp.lit': { settled: true, pool: [{ take: file }] },
    })
  })
})

describe('a pull', () => {
  const finished = (moment: string, id: string) =>
    audition.byKey(key, 'GET', `/pull/sounds/${moment}/${id}`)

  it('answers what is settled, each sound with its words, its model and its licence', async () => {
    await audition.push(key)
    const file = await audition.make(game, owner, { place: 4 })
    const open = await audition.make(game, owner, { moment: 'lamp.lit' })
    await audition.choose(game, owner, 'boat.docks', { files: [file] })
    await audition.choose(game, owner, 'lamp.lit', { files: [open], settled: false })
    const pulled = await audition.answerOf<Pulled>(await audition.byKey(key, 'GET', '/pull'), 200)
    expect(pulled.sounds).toMatchObject([
      {
        moment: 'boat.docks',
        pool: [
          {
            take: file,
            semitones: 0,
            stretch: 1,
            gain: 1,
            prompt: 'A wet rope thrown on planks.',
            model: 'stable-audio-3-small-sfx',
            seed: 4,
            licence: expect.stringContaining('Stability AI Community License') as string,
          },
        ],
      },
    ])
  })

  it('hands out a settled sound as the file that was made, and no sound that is still open', async () => {
    await audition.push(key)
    const file = await audition.make(game, owner, { place: 4 })
    const open = await audition.make(game, owner, { moment: 'lamp.lit' })
    await audition.choose(game, owner, 'boat.docks', { files: [file] })
    await audition.choose(game, owner, 'lamp.lit', { files: [open], settled: false })

    const answer = await finished('boat.docks', file)
    expect(answer.status).toBe(200)
    expect(answer.headers.get('Content-Type')).toBe('audio/wav')
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(
      new Uint8Array(wavOf('boat.docks 4')),
    )
    expect((await finished('lamp.lit', open)).status).toBe(404)
    expect((await finished('boat.docks', open)).status).toBe(404)
  })

  it('hands out a bent sound at its pitch and its length, as it was heard when it was chosen', async () => {
    await audition.push(key)
    const rate = 44_100
    const samples = Float32Array.from({ length: rate / 5 }, (_, at) => Math.sin(at / 16))
    const bend = { semitones: 3, stretch: 1.5 }
    const sound = Wav.write({ rate, samples }).buffer
    const file = await audition.make(game, owner, { sound })
    await audition.choose(game, owner, 'boat.docks', { files: [file], bend })

    const answer = await finished('boat.docks', file)
    const heard = Wav.read(new Uint8Array(await answer.arrayBuffer()))
    const wanted = bentSamples(Wav.read(new Uint8Array(sound))!.samples, rate, bend)
    const loudest = Math.max(1, ...wanted.map(Math.abs))
    expect(heard?.rate).toBe(rate)
    expect(heard?.samples).toHaveLength(samples.length * 1.5)
    heard?.samples.forEach((sample, at) => {
      if (Math.abs(sample - wanted[at]! / loudest) > 0.001) throw new Error(`differs at ${at}`)
    })
  })

  it('says so when a sound cannot be bent, as its file is no PCM', async () => {
    await audition.push(key)
    const file = await audition.make(game, owner)
    await audition.choose(game, owner, 'boat.docks', { files: [file], bend: { semitones: 2 } })
    expect((await finished('boat.docks', file)).status).toBe(415)
  })
})
