// Rules: audition.md, Music: the shortlist in the judge's order with why the first stands first, one place to say what is
// wanted, no row that moves while a song is in hand, and an honest word before every press that casts.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../../../../shared/audition/auditionApi'
import type { CastingLine, CastTake, WholeCasting } from '../../../../shared/casting/castingApi'
import type { CastingCalls } from '../casting/castingClient'
import { castingLineOf } from '../casting/castingLine.fixture'
import {
  bar,
  deafen,
  notes,
  notice,
  openMusic,
  row,
  rows,
  songOf,
  squall,
} from './musicPage.fixture'

const TITLES = ['Rope', 'Fog', 'Lamp', 'Quay', 'Salt', 'Bell', 'Oar', 'Tar'] as const
const cast = TITLES.map((title) => songOf(title))
const before = songOf('An Old Song')

const listed = (songs: readonly Song[]): CastingLine['shortlist'] =>
  songs.map(({ file, title, prompt }, index) => ({
    take: `1a-${index + 1}`,
    file,
    name: title,
    prompt,
    idea: '1a',
    rank: index + 1,
    fit: 0.9 - index / 100,
    best: [
      { ask: 'Does it stay in the background?', wants: 'yes' },
      { ask: 'Is there a voice?', wants: 'no' },
    ],
    worst: { ask: 'Is it a little cold?', wants: 'yes' },
    heard: `A slow accordion, ${title}.`,
    change: 'Fewer bells',
  }))

const lineOf = (change: Partial<CastingLine> = {}, songs: readonly Song[] = cast) =>
  castingLineOf({
    id: 'songs',
    moment: 'harbour',
    subject: 'music',
    inFront: 5,
    made: 20,
    good: 14,
    shortlist: listed(songs),
    suggests: ['Fewer bells'],
    ...change,
  })
const making = { state: 'making', says: 'Second pass: 1 of 4 made', secondsLeft: 600 } as const

const takeOf = (song: Song, left: string | null): CastTake => ({
  id: left === null ? `1a-${song.file}` : '1a-1',
  idea: '1a',
  file: song.file,
  seconds: 90,
  isListed: left === null,
  left,
  answers: null,
  heard: null,
  change: null,
  song: { level: -18, about: '70 beats a minute', shape: [10, 90, 20] },
})
const wholeOf = (line: CastingLine, takes: readonly CastTake[]): WholeCasting => ({
  ...line,
  brief: '',
  questions: [],
  judge: 'a judge',
  passes: [
    {
      ideas: [{ id: '1a', name: 'Tidal', prompt: 'Slow and low.', from: null }],
      ready: 12,
      gated: 0,
      lost: 0,
    },
  ],
  takes: [...takes],
})
const ok = <Value,>(value: Value) => ({ ok: true as const, value })

type Change = {
  readonly line?: Partial<CastingLine>
  readonly calls?: Partial<CastingCalls>
  readonly songs?: readonly Song[]
  readonly hasJudge?: boolean
}
const open = ({ line, calls, songs = cast, hasJudge = true }: Change = {}) =>
  openMusic({
    may: 'owns',
    songs: { harbour: [...songs], storm: [squall] },
    castings: [lineOf(line)],
    hasJudge,
    ...(calls === undefined ? {} : { calls }),
  })
const button = (name: RegExp | string) => screen.getByRole('button', { name })
const titles = () => rows().map((one) => within(one).getByRole('heading').textContent)
const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: /Say what you want/ })
const place = () => screen.getByRole('region', { name: 'The place' })

beforeAll(deafen)
beforeEach(() => localStorage.clear())

describe('the shortlist', () => {
  it('stands in the judge’s order, five in front and three behind one press', async () => {
    const { user } = open()
    expect(titles()).toEqual(['Rope', 'Fog', 'Lamp', 'Quay', 'Salt'])
    await user.click(button('3 more, which fit less'))
    expect(titles()).toEqual([...TITLES])
    await user.keyboard('7')
    expect(within(notes()).getByRole('heading').textContent).toBe('Oar')
  })

  it('says why the first stands first, and never that it is good', () => {
    open()
    const words = place().textContent
    expect(words).toContain('Rope stands first: it fits the place best.')
    expect(words).toContain('Does it stay in the background? Yes. Is there a voice? No.')
    expect(words).toContain('Meets leastIs it a little cold?')
    expect(words).toContain('never what is good')
  })

  it('says of the song in hand what the judge heard, and which it is', async () => {
    const { user } = open()
    await user.keyboard('2')
    expect(notes().textContent).toContain('Second of 8. Among those that fit the place best')
    expect(notes().textContent).toContain('A slow accordion, Fog.')
  })

  it('has notes that a keyboard reaches, as they may be longer than their place', async () => {
    const { user } = open()
    const said = screen.getByRole('region', { name: 'What is said of the song' })
    for (let presses = 0; presses < 60 && document.activeElement !== said; presses += 1)
      await user.tab()
    expect(document.activeElement).toBe(said)
  })

  it('counts a song’s place among those that stand there, whatever the judge heard besides', async () => {
    const ranks = [1, 4, 9, 9, 12, 13, 17, 19]
    const { user } = open({
      line: { shortlist: listed(cast).map((one, index) => ({ ...one, rank: ranks[index] ?? 20 })) },
    })
    await user.keyboard('4')
    expect(notes().textContent).toContain('Third of 8. Among those that fit the place best')
  })

  it('says nothing of an order when nobody judged them', () => {
    const songs = lineOf().shortlist.map((one) => ({
      ...one,
      rank: null,
      fit: null,
      best: [],
      worst: null,
    }))
    open({ line: { good: null, shortlist: songs, why: 'The studio has no judge for songs yet.' } })
    expect(place().textContent).not.toContain('stands first')
    expect(screen.getByText('Nobody judged these')).toBeTruthy()
    expect(button('3 more')).toBeTruthy()
  })

  it('has the songs from before any casting behind a press of their own', async () => {
    const { user } = open({ songs: [...cast, before] })
    await user.click(await screen.findByRole('button', { name: '1 song from before' }))
    expect(titles()).toContain('An Old Song')
  })
})

describe('a casting that goes on', () => {
  it('moves no row while a song is in hand: what is new waits for a press', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const news = songOf('News')
    const next = lineOf(making, [news, ...cast.slice(0, 4)])
    const { user } = open({
      line: { ...making, shortlist: listed(cast.slice(0, 4)) },
      calls: {
        progress: async () => ok(next),
        whole: async () => ok(wholeOf(next, [takeOf(news, null)])),
      },
    })
    await user.keyboard('1')
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(titles()).toEqual(['Rope', 'Fog', 'Lamp', 'Quay'])

    await user.click(button('1 new song, show it'))

    expect(titles()).toEqual(['News', 'Rope', 'Fog', 'Lamp', 'Quay'])
    expect(row('News').getByText('70 beats a minute')).toBeTruthy()
    vi.useRealTimers()
  })

  it('says what it does and for how long still, and can be stopped', async () => {
    const { user, calls } = open({ line: making })
    expect(screen.getByText('Second pass: 1 of 4 made')).toBeTruthy()
    expect(screen.getByText(/^About 10 minutes left\. 8 songs to hear already\./)).toBeTruthy()
    await user.click(button('Stop, keep these 8'))
    expect(calls.stop).toHaveBeenCalledWith('songs')
  })
})

describe('a place that was never cast', () => {
  it('keeps its songs, and says how many are made and how long that takes before a press', async () => {
    const { user, calls } = openMusic({ may: 'owns' })
    expect(titles()).toEqual(['Low Tide', 'The Last Ferry'])
    expect(screen.getByText('This place was never cast')).toBeTruthy()
    expect(screen.getByText(/^A casting makes 20 songs/)).toBeTruthy()
    expect(calls.begin).not.toHaveBeenCalled()
    await user.click(button('Cast this place about 21 minutes'))
    expect(calls.begin).toHaveBeenCalledWith({ moments: ['harbour'] })
  })

  it('casts every open place in one press, with the songs and the time on it', async () => {
    const { user, calls } = openMusic({ may: 'owns' })
    await user.click(button('Cast 3 open places 60 songs, about 64 minutes'))
    expect(calls.begin).toHaveBeenCalledWith({ moments: ['harbour', 'quiet', 'storm'] })
  })

  it('says before a press that no judge would hear them, and offers no casting of all', () => {
    openMusic({ may: 'owns', hasJudge: false })
    expect(
      screen.getByText(/^The studio has no judge for songs yet: a casting makes 12/),
    ).toBeTruthy()
    expect(screen.getByText(/casting all 3 is not offered/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Cast 3/ })).toBeNull()
  })
})

describe('saying what is wanted', () => {
  it('casts new songs from a wish, for this place or from the song in hand', async () => {
    const { user, calls } = open()
    await user.keyboard('2')
    await user.type(field(), 'slower')
    await user.click(screen.getByRole('radio', { name: 'This song' }))
    await user.click(button(/^New songs about 21 minutes/))
    expect(calls.wish).toHaveBeenCalledWith('slower', 'harbour')
    await waitFor(() =>
      expect(calls.begin).toHaveBeenCalledWith({
        moments: ['harbour'],
        from: { name: 'Fog', prompt: 'Fog, for a quiet night' },
        anew: true,
      }),
    )
    expect(screen.getByText('slower')).toBeTruthy()
    expect(titles()).toContain('Rope')
  })

  it('shows what a wish for the whole game would cast before it is made', async () => {
    const { user, calls } = open()
    await user.type(field(), 'never a bell')
    await user.click(screen.getByRole('radio', { name: 'The whole game' }))
    await user.click(button('See what it means'))
    expect(screen.getByText(/^60 songs, about 64 minutes/)).toBeTruthy()
    await user.click(button('Ask it and cast 3 anew'))
    expect(calls.wish).toHaveBeenCalledWith('never a bell', null)
    await waitFor(() => expect(notice()).toBe('Asked. 3 places cast anew; what you kept stays.'))
  })

  it('casts from words that were changed, once old and new stood side by side', async () => {
    const { user, calls } = open()
    await user.keyboard('1n')
    await user.type(screen.getByLabelText('Change them by asking'), 'no drums')
    await user.click(button('Change them'))
    expect(calls.words).toHaveBeenCalledWith(
      'harbour',
      { name: 'Rope', prompt: 'Rope, for a quiet night' },
      'no drums',
    )
    await user.click(await screen.findByRole('button', { name: /^New songs from the new words/ }))
    expect(calls.begin).toHaveBeenCalledWith({
      moments: ['harbour'],
      from: { name: 'Rope', prompt: 'Rope, for a quiet night Drier.' },
      anew: true,
    })
  })

  it('turns a song down with a reason in one press, and keeping it takes that back', async () => {
    const { user, calls, chooseMusic } = open()
    await user.keyboard('1vd')
    expect(calls.refuse).toHaveBeenCalledWith('harbour', cast[0]?.file, 'tiring')
    expect(row('Rope').getByText('Turned down: tiring')).toBeTruthy()
    await waitFor(() =>
      expect(chooseMusic).toHaveBeenLastCalledWith('g', 'harbour', { pool: [], settled: false }, 1),
    )
    await user.keyboard('v')
    expect(calls.forgive).toHaveBeenCalledWith('harbour', cast[0]?.file)
    expect(row('Rope').getByRole('button', { name: 'Kept: Rope' }).textContent).toBe('Kept')
  })

  it('takes a refusal and what it took out back in one step', async () => {
    const { user, calls } = open()
    await user.keyboard('1va{Backspace}')
    expect(calls.forgive).toHaveBeenCalled()
    expect(row('Rope').getByRole('button', { name: 'Kept: Rope' }).textContent).toBe('Kept')
  })
})

describe('a song that is not picked', () => {
  it('is turned down on its own row, without a reason and without being heard, and leaves the choice', async () => {
    const { user, calls, chooseMusic } = open()
    await user.click(row('Fog').getByRole('button', { name: 'Keep Fog' }))
    await user.click(row('Fog').getByRole('button', { name: 'Not Fog' }))
    expect(calls.refuse).toHaveBeenCalledWith('harbour', cast[1]?.file, null)
    expect(row('Fog').getByText('Turned down')).toBeTruthy()
    expect(within(bar()).getByRole('button', { name: 'Play' })).toBeTruthy()
    await waitFor(() =>
      expect(chooseMusic).toHaveBeenLastCalledWith('g', 'harbour', { pool: [], settled: false }, 1),
    )
  })

  it('is taken back by the same press, whatever the reason was', async () => {
    const { user, calls } = open()
    await user.keyboard('2s')
    const not = row('Fog').getByRole('button', { name: 'Not Fog' })
    expect(not.getAttribute('aria-pressed')).toBe('true')
    await user.click(not)
    expect(calls.forgive).toHaveBeenCalledWith('harbour', cast[1]?.file)
    expect(row('Fog').queryByText(/Turned down/)).toBeNull()
  })

  it('has a key, and a button in the bar for the song in hand', async () => {
    const { user, calls } = open()
    const inBar = () => within(bar()).getByRole<HTMLButtonElement>('button', { name: 'Not this' })
    expect(inBar().disabled).toBe(true)
    await user.keyboard('1g')
    expect(calls.refuse).toHaveBeenCalledWith('harbour', cast[0]?.file, null)
    expect(inBar().getAttribute('aria-pressed')).toBe('true')
    await user.click(inBar())
    expect(calls.forgive).toHaveBeenCalledWith('harbour', cast[0]?.file)
  })

  it('offers new songs from new words, with how many and how long, and casts them on a press', async () => {
    const { user, calls } = open()
    expect(screen.queryByRole('button', { name: /^Make new songs/ })).toBeNull()
    await user.keyboard('1g2g')
    expect(screen.getByText('2 songs turned down')).toBeTruthy()
    await user.click(button('Make new songs about 21 minutes'))
    expect(calls.begin).toHaveBeenCalledWith({ moments: ['harbour'], anew: true })
    // What is being cast knows of them already.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^Make new songs/ })).toBeNull(),
    )
  })

  it('offers them for songs that were never cast, without a judge as well', async () => {
    const { user } = openMusic({ may: 'owns', hasJudge: false })
    await user.click(row('Low Tide').getByRole('button', { name: 'Not Low Tide' }))
    expect(screen.getByText('1 song turned down')).toBeTruthy()
    expect(button(/^Make new songs about/)).toBeTruthy()
  })
})

describe('what a casting left out', () => {
  const out = songOf('Tidal')
  const line = lineOf()
  const calls = {
    whole: async () =>
      ok(wholeOf(line, [...cast.map((one) => takeOf(one, null)), takeOf(out, 'weak')])),
    rescue: vi.fn<CastingCalls['rescue']>(async () => ok({ file: out.file })),
  }

  it('is heard with its reason, and stands under the shortlist once it is brought back', async () => {
    const { user } = open({ calls })
    await user.click(button(/^20 made, 8 shown/))
    await user.click(await screen.findByRole('button', { name: 'Tidal weak' }))
    expect(within(bar()).getByRole('button', { name: 'Hold' })).toBeTruthy()
    await user.click(button('Bring Tidal back'))
    const back = await screen.findByRole('region', { name: 'Brought back' })
    expect(within(back).getByRole('heading', { name: 'Tidal' })).toBeTruthy()
  })

  it('is brought back by keeping it', async () => {
    const { user, chooseMusic } = open({ calls })
    await user.keyboard('m')
    await user.click(await screen.findByRole('button', { name: 'Tidal weak' }))
    await user.keyboard('v')
    await waitFor(() =>
      expect(chooseMusic).toHaveBeenCalledWith(
        'g',
        'harbour',
        { pool: [out.file], settled: false },
        0,
      ),
    )
    expect(calls.rescue).toHaveBeenLastCalledWith('songs', '1a-1')
  })

  it('is told from the songs from before when the page is opened later', async () => {
    open({ calls, songs: [...cast, out, before] })
    const back = await screen.findByRole('region', { name: 'Brought back' })
    expect(
      within(back)
        .getAllByRole('heading')
        .map((one) => one.textContent),
    ).toEqual(['Brought back ', 'Tidal'])
    expect(button('1 song from before')).toBeTruthy()
  })
})

describe('the keys', () => {
  it('go to the wish, and do nothing while it is typed', async () => {
    const { user } = open()
    await user.keyboard('1[Slash]')
    await waitFor(() => expect(document.activeElement).toBe(field()))
    await user.keyboard('valk')
    expect(field().value).toBe('valk')
    expect(row('Rope').getByRole('button', { name: 'Keep Rope' }).textContent).toBe('Keep')
  })

  it('leave a song alone for who may only listen', async () => {
    const { user, calls } = openMusic({
      may: 'listens',
      songs: { harbour: [...cast] },
      castings: [lineOf()],
    })
    await user.keyboard('1ag')
    fireEvent.keyDown(document.body, { code: 'Slash' })
    expect(calls.refuse).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Turn it down' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Not / })).toBeNull()
  })
})
