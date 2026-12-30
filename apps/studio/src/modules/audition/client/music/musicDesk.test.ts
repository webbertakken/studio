// Rules: audition.md, Music: a song is heard under the game or alone, it goes on where it was held, what is chosen is
// saved at once, and a place settles with a song in it. One song at a time, each with its place kept, and a step to
// another keeps the way it is heard.
import { describe, expect, it, vi } from 'vitest'
import type { ChosenMusic, OpenGame, Song } from '../../../../shared/audition/auditionApi'
import { harbour, lamp, readSheet, storm } from '../../../../shared/audition/harbourLights.fixture'
import type { MusicChoice } from '../../../../shared/audition/musicChoice'
import type { SaveAnswer } from '../choiceKeeper'
import { createMusicDesk, type SongBoard } from './musicDesk'
import type { DeckState, SongDeck } from './songDeck'
import type { Spot } from './songSpots'

const songOf = (title: string): Song => ({
  file: `${title.toLowerCase().replaceAll(' ', '-')}.mp3`,
  title,
  about: '96 beats a minute',
  prompt: 'Low water, no drums',
  model: 'ace-music-v1-flash',
  seed: 1,
  seconds: 120,
  level: -20,
  shape: [...Array.from({ length: 50 }, () => 30), ...Array.from({ length: 10 }, () => 90)],
})
const [tide, ferry, squall] = [songOf('Low tide'), songOf('Last ferry'), songOf('Squall')]
const quiet = { ...harbour, id: 'quiet', name: 'The quiet hour' }

const pool = (...songs: Song[]): ChosenMusic => ({
  pool: songs.map((one) => one.file),
  settled: false,
  revision: 3,
})

type Playing = Parameters<SongDeck['play']>[0]

const openDeck = () => {
  let state: DeckState = { playing: null, heard: null }
  let told = () => undefined as void
  let last: Playing | null = null
  let second = 0
  const set = (change: DeckState) => {
    state = change
    told()
  }
  const deck: SongDeck = {
    listen: (tell) => {
      told = tell
      return () => true
    },
    get: () => state,
    second: () => second,
    play: (asked) => {
      last = asked
      second = asked.passages[0]?.from ?? 0
      set({ playing: { file: asked.file, way: asked.way }, heard: asked.file })
    },
    hold: () => set({ playing: null, heard: null }),
    duck: vi.fn(),
  }
  return {
    deck,
    last: () => last,
    at: (to: number) => {
      second = to
    },
  }
}

/** A round that plays on under the songs of the harbour. */
const openRound = () => {
  let state = { isPlaying: false, saying: null as object | null }
  let told = () => undefined as void
  const set = (change: Partial<typeof state>) => {
    state = { ...state, ...change }
    told()
  }
  return {
    speaks: (saying: object | null) => set({ saying }),
    get: () => state,
    listen: (tell: () => void) => {
      told = tell
      return () => true
    },
    toggle: () => set({ isPlaying: !state.isPlaying }),
    leave: () => set({ isPlaying: false }),
  }
}

type Asked = {
  readonly at?: string
  readonly music?: Record<string, ChosenMusic>
  readonly answer?: SaveAnswer
  readonly spots?: readonly Spot[]
  readonly board?: SongBoard
}

const open = ({ at = 'harbour', music = {}, answer, spots = [], board }: Asked = {}) => {
  const kept = { spots, now: 0 }
  const game: OpenGame = {
    game: { id: 'g', name: 'Harbour Lights', may: 'chooses', pushedAt: null },
    sheet: readSheet({ moments: [lamp, harbour, quiet, storm] }),
    files: {},
    takes: {},
    sounds: {},
    scripts: {},
    recordings: [],
    songs: { harbour: [tide, ferry], storm: [squall] },
    music,
  }
  const played = openDeck()
  const round = openRound()
  const save = vi.fn(
    async (_place: string, _choice: MusicChoice, revision: number): Promise<SaveAnswer> =>
      answer ?? { ok: true, revision: revision + 1 },
  )
  const theirs = { ...game, music: { harbour: pool(ferry) } }
  const desk = createMusicDesk(game, at, {
    deck: played.deck,
    gameAt: (place) => (place === 'harbour' ? (round as never) : null),
    save,
    look: async () => theirs,
    spots: { read: () => kept.spots, write: (now) => void (kept.spots = now) },
    now: () => kept.now,
    after: () => () => undefined,
    ...(board === undefined ? {} : { board: () => board }),
  })
  const passages = () =>
    played.last()?.passages.map(({ song, from }) => [song.file, from] as const) ?? []
  return { desk, ...played, round, save, passages, kept }
}

const settled = () => new Promise((resolve) => setTimeout(resolve))

describe('a song', () => {
  it('is heard under the round it plays in, and holds with it', () => {
    const { desk, round } = open()
    desk.press(tide.file)
    expect(desk.get()).toMatchObject({ hand: tide.file, playing: { file: tide.file } })
    expect(round.get().isPlaying).toBe(true)
    desk.all()
    expect(desk.get().playing).toBeNull()
    expect(round.get().isPlaying).toBe(false)
  })

  it('goes on where it was held, and another one begins at its beginning', () => {
    const { desk, at, passages } = open()
    desk.press(tide.file)
    at(44)
    desk.press(tide.file)
    expect(desk.secondOf(tide.file)).toBe(44)
    desk.all()
    expect(passages()).toEqual([[tide.file, 44]])
    desk.press(ferry.file)
    expect(passages()).toEqual([[ferry.file, 0]])
  })

  it('goes on alone in the same second, and under the game again', () => {
    const { desk, round, last } = open()
    desk.press(tide.file)
    const asked = last()
    desk.changeHow()
    expect(round.get().isPlaying).toBe(false)
    desk.changeHow()
    expect(round.get().isPlaying).toBe(true)
    expect(last()).toBe(asked)
  })

  it('is followed by the next one, and the last one by silence', () => {
    const { desk, last, passages } = open()
    desk.all()
    last()?.onEnd?.()
    expect(passages()).toEqual([[ferry.file, 0]])
    last()?.onEnd?.()
    expect(passages()).toEqual([[ferry.file, 0]])
  })

  it('plays on from any second, and one back or one on', () => {
    const { desk, passages } = open()
    desk.goTo(tide.file, 300)
    expect(passages()).toEqual([[tide.file, 119]])
    desk.walk(1)
    expect(passages()).toEqual([[ferry.file, 0]])
    desk.walk(1)
    desk.walk(-1)
    expect(passages()).toEqual([[tide.file, 0]])
  })

  it('is lower while the narrator speaks', () => {
    const { desk, deck, round } = open()
    desk.press(tide.file)
    round.speaks({})
    expect(deck.duck).toHaveBeenLastCalledWith(true)
    desk.all()
    expect(deck.duck).toHaveBeenLastCalledWith(false)
  })

  it('says when it could not be loaded', () => {
    const { desk, last } = open()
    desk.press(tide.file)
    last()?.onLost()
    expect(desk.get().notice).toBe('This song could not be loaded. Press it again.')
  })
})

describe('the songs of a casting', () => {
  const [bell, fog, quay] = [songOf('Bell'), songOf('Fog'), songOf('Quay')]
  const board: SongBoard = {
    shortlist: [bell.file, fog.file, ferry.file],
    inFront: 2,
    back: [quay.file],
    earlier: [],
    isCast: (file) => file === ferry.file,
    isWhole: true,
  }
  const cast = (change: Partial<SongBoard> = {}) => {
    const opened = open({ board: { ...board, ...change } })
    opened.desk.know('harbour', [bell, fog, quay])
    return opened
  }
  const seen = ({ desk }: Pick<ReturnType<typeof open>, 'desk'>) =>
    desk.rows().map((one) => one.title)

  it('stand in the judge’s order, and what is behind a press is heard once it is seen', () => {
    const { desk, last } = cast()
    expect(desk.groups().map(({ id, isShown }) => [id, isShown])).toEqual([
      ['front', true],
      ['more', false],
      ['back', true],
      ['before', false],
    ])
    expect(seen({ desk })).toEqual(['Bell', 'Fog', 'Quay'])
    desk.fold('more')
    expect(seen({ desk })).toEqual(['Bell', 'Fog', 'Last ferry', 'Quay'])
    desk.press(fog.file)
    last()?.onEnd?.()
    expect(desk.inHand()?.title).toBe('Last ferry')
    desk.fold('more')
    expect(seen({ desk })).toEqual(['Bell', 'Fog', 'Quay'])
  })

  it('call no song one from before while the castings of the place are not all known', () => {
    const { desk } = cast({ isWhole: false })
    expect(desk.groups().map(({ id }) => id)).not.toContain('before')
  })

  it('leave the songs from before in front where they found nothing', () => {
    const { desk } = cast({ shortlist: [], back: [] })
    expect(seen({ desk })).toEqual(['Low tide'])
    expect(desk.groups()[0]).toMatchObject({ id: 'before', isFolding: false })
  })

  it('are kept like any other, and one that is not known does not stand there', () => {
    const { desk } = cast({ shortlist: [bell.file, 'unknown.mp3'] })
    expect(seen({ desk })).toEqual(['Bell', 'Quay'])
    desk.turn(bell.file)
    expect(desk.choiceAt('harbour').pool).toEqual([bell.file])
  })
})

describe('the place of a song', () => {
  it('is kept while others are heard, and forgotten at its end', () => {
    const { desk, at, last, passages } = open()
    desk.press(tide.file)
    at(44)
    desk.press(ferry.file)
    at(70)
    desk.walk(-1)
    expect(passages()).toEqual([[tide.file, 44]])
    expect(desk.secondOf(ferry.file)).toBe(70)
    last()?.onEnd?.()
    expect(passages()).toEqual([[ferry.file, 70]])
    expect(desk.secondOf(tide.file)).toBe(0)
  })

  it('stays where it was while the song is heard in a short way', () => {
    const { desk, at } = open()
    desk.press(tide.file)
    at(44)
    desk.hearSo(tide.file, 'short')
    at(100)
    desk.all()
    expect(desk.secondOf(tide.file)).toBe(44)
  })

  it('is there again when the page is opened anew, and the song that was heard last goes on', () => {
    const first = open()
    first.desk.press(ferry.file)
    first.at(30)
    first.desk.leave()
    const { desk, passages } = open({ spots: first.kept.spots })
    expect(desk.get().hand).toBeNull()
    desk.all()
    expect(passages()).toEqual([[ferry.file, 30]])
  })
})

describe('a step to another song', () => {
  it('goes from loudest part to loudest part, under the game', () => {
    const { desk, round, passages } = open()
    desk.hearSo(tide.file, 'loudest')
    expect(passages()).toEqual([[tide.file, 100]])
    expect(round.get().isPlaying).toBe(true)
    desk.walk(1)
    expect(desk.get().playing).toEqual({ file: ferry.file, way: 'loudest' })
    expect(passages()).toEqual([[ferry.file, 100]])
    desk.press(tide.file)
    expect(desk.get().playing).toEqual({ file: tide.file, way: 'loudest' })
  })

  it('has each its thirty seconds, one after the other', () => {
    const { desk, last } = open()
    desk.hearSo(tide.file, 'short')
    last()?.onEnd?.()
    expect(desk.get().playing).toEqual({ file: ferry.file, way: 'short' })
  })

  it('stays with the seam that is judged, once it was heard', () => {
    const { desk, last, passages } = open()
    desk.hearSo(tide.file, 'seam')
    last()?.onEnd?.()
    expect(passages()).toEqual([[tide.file, 114]])
    desk.walk(1)
    expect(desk.get().playing).toEqual({ file: ferry.file, way: 'seam' })
  })

  it('hears a song whole again once it was held', () => {
    const { desk } = open()
    desk.hearSo(tide.file, 'short')
    desk.all()
    desk.all()
    expect(desk.get().playing).toEqual({ file: tide.file, way: 'whole' })
  })

  it('means the song that just ended for a key that comes as the next begins', () => {
    const { desk, last, kept } = open()
    desk.press(tide.file)
    last()?.onEnd?.()
    kept.now = 400
    desk.turn()
    expect(desk.choiceAt('harbour').pool).toEqual([tide.file])
    kept.now = 2000
    desk.turn()
    expect(desk.choiceAt('harbour').pool).toEqual([tide.file, ferry.file])
  })
})

describe('the short ways', () => {
  it('are heard without the game, and a second press holds', () => {
    const { desk, round, passages } = open()
    desk.hearSo(tide.file, 'seam')
    expect(desk.get().playing).toEqual({ file: tide.file, way: 'seam' })
    expect(round.get().isPlaying).toBe(false)
    expect(passages()).toEqual([[tide.file, 114]])
    desk.hearSo(tide.file, 'seam')
    expect(desk.get().playing).toBeNull()
    desk.hearSo(tide.file, 'short')
    expect(passages()).toHaveLength(6)
  })

  it('come from the song that was chosen for the place before', () => {
    const { desk, passages } = open({ at: 'storm', music: { harbour: pool(ferry) } })
    const [before] = desk.befores()
    expect(before).toMatchObject({ place: { id: 'harbour' }, song: { file: ferry.file } })
    desk.hearSo(squall.file, 'coming', before)
    expect(passages()).toEqual([
      [ferry.file, 60],
      [squall.file, 0],
    ])
  })

  it('come from its first song while nothing is chosen there', () => {
    expect(open({ at: 'storm' }).desk.befores()[0]?.song?.file).toBe(tide.file)
  })
})

describe('the choice', () => {
  it('holds the songs in the order they were put in, each saved at once', async () => {
    const { desk, save } = open()
    desk.turn(ferry.file)
    await settled()
    desk.turn(tide.file)
    expect(desk.choiceAt('harbour').pool).toEqual([ferry.file, tide.file])
    await settled()
    expect(
      save.mock.calls.map(([place, choice, revision]) => [place, choice.pool, revision]),
    ).toEqual([
      ['harbour', [ferry.file], 0],
      ['harbour', [ferry.file, tide.file], 1],
    ])
    desk.turn(ferry.file)
    expect(desk.choiceAt('harbour').pool).toEqual([tide.file])
    expect(desk.undo()).toBe('harbour')
    expect(desk.choiceAt('harbour').pool).toEqual([ferry.file, tide.file])
  })

  it('settles with the song in hand, and goes to the next place that has a song', () => {
    const { desk } = open()
    expect(desk.settle()).toBeNull()
    expect(desk.get().notice).toBe('Keep a song first.')
    desk.press(tide.file)
    expect(desk.settle()).toBe('storm')
    expect(desk.choiceAt('harbour')).toMatchObject({ pool: [tide.file], settled: true })
    desk.turn(ferry.file)
    expect(desk.choiceAt('harbour').settled).toBe(false)
  })

  it('makes way for what somebody else chose first', async () => {
    const { desk } = open({ answer: { ok: false, status: 409, why: 'later' } })
    desk.turn(tide.file)
    await settled()
    expect(desk.choiceAt('harbour')).toEqual(pool(ferry))
    expect(desk.get().notice).toBe('Somebody else chose here meanwhile. This is their choice.')
  })

  it('needs a song in hand', () => {
    const { desk } = open()
    desk.turn()
    expect(desk.get().notice).toBe('Press a song first.')
  })
})

describe('another place', () => {
  it('is the one before or after, and there is none past the last', () => {
    const { desk } = open()
    expect([desk.neighbour(-1), desk.neighbour(1)]).toEqual([null, 'quiet'])
  })

  it('opens in silence with nothing in hand', () => {
    const { desk } = open()
    desk.press(tide.file)
    desk.open('storm')
    expect(desk.get()).toMatchObject({ place: 'storm', hand: null, playing: null })
    desk.all()
    expect(desk.inHand()?.title).toBe('Squall')
  })
})
