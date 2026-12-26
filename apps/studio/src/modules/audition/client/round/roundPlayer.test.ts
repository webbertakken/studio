// Rules: audition.md, The round: it plays what is in the pools, one press changes the whole round at the same second,
// and it stands at its second when a person comes back to it.
import { describe, expect, it } from 'vitest'
import type { ChosenSound } from '../../../../shared/audition/auditionApi'
import { docks, harbour, lamp, readSheet } from '../../../../shared/audition/harbourLights.fixture'
import { Script } from '../../../../shared/audition/scriptChoice'
import { SoundChoice } from '../../../../shared/audition/soundChoice'
import { RoundPlan } from './roundPlan'
import { createRoundPlayer, type Laid, type RoundSong } from './roundPlayer'

const horn = {
  ...lamp,
  id: 'horn',
  name: 'The horn',
  sound: { seconds: 6, loop: true, now: [{ src: 'now/horn.mp3' }] },
}
const [firstLine, secondLine] = docks.narration.lines
const sheet = readSheet({
  moments: [
    {
      ...harbour,
      music: { ...harbour.music, now: [{ src: 'songs/night.mp3', title: 'Low tide' }] },
    },
    lamp,
    horn,
    {
      ...docks,
      sound: { ...docks.sound, now: [{ src: 'now/rope.mp3' }] },
      narration: { lines: [{ ...firstLine, now: { en: 'said/a.mp3' } }, secondLine] },
    },
  ],
  scenes: [
    {
      id: 'evening',
      name: 'An evening',
      seconds: 20,
      film: 'scenes/evening.mp4',
      hits: [
        { at: 0, moment: 'harbour' },
        { at: 2, moment: 'boat.docks', where: { x: 0.2, y: 0.5 } },
        { at: 2.2, moment: 'boat.docks' },
        { at: 5, moment: 'horn', until: 9 },
        { at: 6, moment: 'boat.docks', line: 'docks.a' },
        { at: 12, moment: 'lamp.lit' },
      ],
    },
  ],
})

const chosen = (...takes: string[]): ChosenSound => ({
  ...SoundChoice.none,
  revision: 1,
  pool: takes.map((take) => ({ id: take, take, name: take, semitones: 0, stretch: 1, gain: 1 })),
})

type Asked = { readonly songs?: readonly RoundSong[]; readonly loops?: boolean }

const open = async (
  choices: Record<string, ChosenSound> = {},
  script = Script.none,
  { songs = [], loops = false }: Asked = {},
) => {
  const laid: Laid[] = []
  const said: string[] = []
  const asked: string[] = []
  let isDucked = false
  const frames: (() => void)[] = []
  const film = {
    currentTime: 0,
    seeking: false,
    ended: false,
    play: async () => undefined,
    pause: () => said.push('film held'),
  }
  const [round] = RoundPlan.of(sheet)
  if (round === undefined) throw new Error('no round')
  const player = createRoundPlayer(round, {
    ears: {
      ready: async (url) => {
        asked.push(url)
        return url.includes('lost') ? null : { level: -26, peak: 0.5, seconds: 3 }
      },
      wake: () => undefined,
      lay: (sound) => laid.push(sound),
      hush: (channel) => said.push(`hush ${channel ?? 'all'}`),
      open: (channel, isOpen) => said.push(`${channel} ${isOpen ? 'on' : 'off'}`),
      duck: (isOn) => {
        isDucked = isOn
      },
    },
    urlOf: (file) => `/${file}`,
    poolAt: (moment) => choices[moment]?.pool ?? [],
    songsAt: () => songs,
    loops,
    lineAt: (moment, line) => {
      const own = sheet.moments.find((one) => one.id === moment)
      const lines = own === undefined ? [] : Script.linesOf(own, script)
      return lines.find((one) => one.id === line) ?? null
    },
    frame: (run) => {
      frames.push(run)
      return () => frames.splice(0, frames.length)
    },
  })
  player.attach(film)
  await player.open()
  const drawFrame = (second: number) => {
    film.currentTime = second
    for (const run of frames.splice(0, frames.length)) run()
  }
  /** Runs the film on to a second, a frame at a time. */
  const runTo = (second: number) => {
    while (film.currentTime < second && frames.length > 0)
      drawFrame(Math.min(second, film.currentTime + 1 / 60))
  }
  const urls = () => laid.map((one) => one.url)
  return {
    player,
    film,
    laid,
    said,
    runTo,
    drawFrame,
    urls,
    choices,
    asked,
    isDucked: () => isDucked,
  }
}

/** The second of the round a sound was laid at: it is laid a little ahead of its place. */
const near = (seconds: number) => expect.closeTo(seconds, 1) as number

describe('the whole round', () => {
  it('lays every sound, line and song at its place, a little ahead', async () => {
    const { player, laid, runTo } = await open()
    player.toggle()
    runTo(7)
    expect(laid.map(({ url, channel }) => [url, channel])).toEqual([
      ['/songs/night.mp3', 'music'],
      ['/now/rope.mp3', 'sounds'],
      ['/now/rope.mp3', 'sounds'],
      ['/now/horn.mp3', 'sounds'],
      ['/said/a.mp3', 'narrator'],
    ])
    for (const { after } of laid) expect(after).toBeLessThanOrEqual(0.12)
    expect(laid[1]?.after).toBeGreaterThan(0.09)
    expect(laid[3]).toMatchObject({ loops: true, lasts: near(4) })
    expect(player.get().saying?.line.id).toBe('docks.a')
    runTo(9.4)
    expect(player.get().saying).toBeNull()
  })

  it('plays the pool in turn, and says where each is heard', async () => {
    const { player, runTo, urls } = await open({ 'boat.docks': chosen('one', 'two') })
    player.toggle()
    runTo(2.3)
    expect(urls()).toEqual(['/songs/night.mp3', '/one', '/two'])
    const { heard } = player.get()
    expect(heard.map(({ hit }) => hit.at)).toEqual([2, 2.2])
    expect(player.here()).toBe('boat.docks')
  })

  it('stands at its end as at its beginning', async () => {
    const { player, film, said, runTo } = await open()
    player.toggle()
    runTo(20)
    expect(player.get()).toMatchObject({ isPlaying: false, at: 0 })
    expect(film.currentTime).toBe(0)
    expect(said).toContain('hush all')
  })
})

describe("today's sounds against the choice", () => {
  it('changes the whole round at the same second, held sounds too', async () => {
    const { player, film, laid, said, runTo } = await open({
      horn: chosen('one'),
      'boat.docks': chosen('two'),
    })
    player.toggle()
    runTo(7)
    laid.length = 0
    player.changeSides()
    expect(film.currentTime).toBeCloseTo(7)
    expect(said).toContain('hush sounds')
    expect(laid).toEqual([
      expect.objectContaining({ url: '/now/horn.mp3', from: near(2), lasts: near(2), after: 0 }),
    ])
    expect(player.get()).toMatchObject({ isToday: true, isPlaying: true })
  })
})

describe('a second of the round', () => {
  it('stands while a person is away', async () => {
    const { player, film, runTo } = await open()
    player.toggle()
    runTo(7)
    player.attach(null)
    expect(player.get()).toMatchObject({ isPlaying: false, at: near(7) })
    const again = { ...film, currentTime: 0 }
    player.attach(again)
    expect(again.currentTime).toBeCloseTo(7)
    expect(player.here()).toBe('horn')
    expect(player.get().heard).toEqual([])
  })

  it('takes up a line, a song and a held sound where they are', async () => {
    const { player, laid, runTo } = await open()
    player.from(7)
    runTo(7.1)
    expect(laid.map(({ url, from }) => [url, from])).toEqual([
      ['/now/horn.mp3', near(2)],
      ['/said/a.mp3', near(1)],
      ['/songs/night.mp3', near(7)],
    ])
  })

  it('plays one place at a time, on and back, and holds after it', async () => {
    const { player, film, runTo } = await open()
    player.step(1)
    expect(film.currentTime).toBeCloseTo(1.88)
    runTo(4)
    expect(player.get()).toMatchObject({ isPlaying: false, picked: 'boat.docks', at: near(2.55) })
    player.step(1)
    expect(film.currentTime).toBeCloseTo(2.08)
    player.step(1)
    expect(player.here()).toBe('horn')
    player.step(-1)
    expect(film.currentTime).toBeCloseTo(2.08)
  })

  it('is where a person puts it, playing or not', async () => {
    const { player, film, laid, runTo } = await open()
    player.goTo(11.95)
    expect([film.currentTime, player.second(), player.get().isPlaying]).toEqual([
      11.95,
      11.95,
      false,
    ])
    player.toggle()
    player.goTo(5)
    runTo(5.05)
    expect(player.get()).toMatchObject({ isPlaying: true, at: 5 })
    expect(laid.map(({ url }) => url)).toContain('/now/horn.mp3')
  })

  it('keeps the moment a person took, until it plays on', async () => {
    const { player, runTo } = await open()
    player.toggle()
    runTo(3)
    player.pick('lamp.lit')
    runTo(5.5)
    expect(player.here()).toBe('lamp.lit')
    player.toggle()
    player.toggle()
    runTo(5.6)
    expect(player.here()).toBe('horn')
  })
})

describe('the three voices', () => {
  it('fall silent and come back, each by itself', async () => {
    const { player, said } = await open()
    player.turn('narrator')
    expect([...player.get().off]).toEqual(['narrator'])
    player.turn('narrator')
    expect([...player.get().off]).toEqual([])
    expect(said).toEqual(['narrator off', 'narrator on'])
  })

  it('leave out what cannot be had', async () => {
    const { player, runTo, urls } = await open({ 'boat.docks': chosen('lost') })
    player.toggle()
    runTo(3)
    expect(urls()).toEqual(['/songs/night.mp3'])
  })
})

describe('the music of the round', () => {
  const songs = ['ferry', 'tide'].map((file) => ({
    file,
    title: `The ${file}`,
    model: 'an-organ',
    level: -20,
  }))

  it('is the first song that was chosen, as loud as in the game, and no more is fetched', async () => {
    const { player, laid, runTo, asked } = await open({}, Script.none, { songs })
    player.toggle()
    runTo(1)
    expect(laid).toMatchObject([{ url: '/ferry', channel: 'music', lasts: near(20) }])
    expect(laid[0]?.gain).toBeCloseTo(0.5)
    expect(asked).not.toContain('/tide')
    const [lane] = player.round.songs
    expect(lane && player.songIn(lane)).toMatchObject({ title: 'The ferry', model: 'an-organ' })
    player.changeSides()
    expect(lane && player.songIn(lane)).toMatchObject({ title: 'Low tide', model: null })
    expect(laid.at(-1)?.url).toBe('/songs/night.mp3')
  })

  it('gives way while the narrator speaks', async () => {
    const { player, runTo, isDucked } = await open()
    player.from(5)
    runTo(5.8)
    expect(isDucked()).toBe(false)
    runTo(6.2)
    expect(isDucked()).toBe(true)
    runTo(10)
    expect(isDucked()).toBe(false)
  })
})

describe('a round that something else is heard over', () => {
  it('begins anew at its end', async () => {
    const { player, film, laid, runTo, drawFrame } = await open({}, Script.none, { loops: true })
    player.from(19)
    runTo(19.9)
    drawFrame(19.96)
    expect(player.get()).toMatchObject({ isPlaying: true, at: 0 })
    expect(film.currentTime).toBe(0)
    laid.length = 0
    runTo(2.3)
    expect(laid.map(({ url }) => url)).toEqual([
      '/songs/night.mp3',
      '/now/rope.mp3',
      '/now/rope.mp3',
    ])
  })
})

describe('a line of the round', () => {
  const [line] = docks.narration.lines
  const own = {
    id: 'docks.a',
    today: line?.words ?? {},
    words: line?.words ?? {},
    isAdded: false,
    was: [],
  }
  const NEW = { file: `${'b'.repeat(64)}.mp3`, words: 'Home at last.' }

  it('is heard as it was said again, and as today with one press', async () => {
    const { player, laid, runTo } = await open({}, Script.take(Script.none, own, 'en', NEW))
    player.from(5.9)
    runTo(6.1)
    const { saying } = player.get()
    expect(laid.map(({ url }) => url)).toContain(`/${NEW.file}`)
    expect(saying && player.wordsOf(saying)).toBe(NEW.words)
    expect(player.linesAnew()).toBe(1)
    player.changeSides()
    expect(laid.at(-1)?.url).toBe('/said/a.mp3')
    expect(saying && player.wordsOf(saying)).toBe(line?.words.en)
  })

  it('is left out when it is never said', async () => {
    const { player, laid, runTo } = await open({}, Script.leaveOut(Script.none, own, true))
    player.from(5.9)
    runTo(6.5)
    expect(laid.map(({ url }) => url)).not.toContain('/said/a.mp3')
    expect(player.get().saying).toBeNull()
  })
})
