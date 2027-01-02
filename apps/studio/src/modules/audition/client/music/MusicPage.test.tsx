// Rules: audition.md, Music: a song is heard with a press and from any second, its maker is named where it plays, the
// choice is saved, and who may only listen changes nothing.
import { fireEvent, screen, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  bar,
  deafen,
  ferry,
  notes,
  notice,
  openMusic as open,
  row,
  rows,
  tide,
} from './musicPage.fixture'

beforeAll(deafen)
beforeEach(() => localStorage.clear())

describe('a place with music', () => {
  it('says how long it is heard, and how many songs it would like', () => {
    open()
    expect(document.querySelector('.row-head')?.textContent).toBe(
      'The harbour at nightabout 4 minutes on end · the game would like 3 songs here',
    )
    expect(rows()).toHaveLength(2)
  })

  it('says that no song was made yet, and offers nothing to press', () => {
    open({ moment: 'quiet' })
    expect(screen.getByText('No songs here yet')).toBeTruthy()
    for (const name of ['Play', 'Loudest', 'In 30 s'])
      expect(within(bar()).getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true)
  })

  it('says why its songs are heard alone when no round of it was filmed', () => {
    open({ moment: 'storm' })
    expect(screen.queryByRole('group', { name: 'How a song is heard' })).toBeNull()
    expect(document.querySelector('.song-under')?.textContent).toMatch(/^No round of this place/)
  })
})

describe('a song', () => {
  it('names its maker with a link where it is played, and its model when there is no such maker', () => {
    const { unmount } = open()
    const maker = row('Low Tide').getByRole<HTMLAnchorElement>('link', { name: 'ACE Music' })
    expect(maker.href).toBe('https://acemusic.ai/')
    unmount()
    open({ moment: 'storm' })
    expect(row('Black Water').getByText('an-old-organ')).toBeTruthy()
  })

  it('is heard with a press or its number, and is then in hand', async () => {
    const { user, pair } = open()
    await user.click(row('Low Tide').getByRole('button', { name: 'Play Low Tide' }))
    expect(pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/low-tide.mp3',
      at: 0,
      loops: false,
    })
    expect(row('Low Tide').getByRole('button', { name: 'Hold Low Tide' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Hold the song' })).toBeTruthy()
    await user.keyboard('2')
    expect(notes().textContent).toContain('The Last Ferry, for a quiet night')
    await user.keyboard(' ')
    expect(screen.getByRole('button', { name: 'Play the song' })).toBeTruthy()
  })

  it('plays from the second that is pressed', () => {
    const { pair } = open()
    const slider = row('Low Tide').getByRole('slider', { name: 'Low Tide, from any second' })
    fireEvent.change(slider, { target: { value: '90' } })
    expect(pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/low-tide.mp3',
      at: 90,
      loops: false,
    })
  })

  it('is heard from its loudest part and in short by a key, and the next one so as well', async () => {
    const { user, pair } = open()
    await user.keyboard('l')
    const loudest = within(bar()).getByRole('button', { name: 'Loudest' })
    expect(loudest.getAttribute('aria-pressed')).toBe('true')
    expect(pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/low-tide.mp3',
      at: 82,
      loops: false,
    })
    await user.keyboard('x')
    expect(pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/the-last-ferry.mp3',
      at: 82,
      loops: false,
    })
    await user.keyboard('k')
    const short = within(bar()).getByRole('button', { name: 'In 30 s' })
    expect(short.getAttribute('aria-pressed')).toBe('true')
  })

  it('marks its loudest part, unless none stands out', () => {
    const { unmount } = open()
    expect(document.querySelectorAll('.wave-loudest')).toHaveLength(2)
    unmount()
    open({ moment: 'storm' })
    expect(document.querySelector('.wave-loudest')).toBeNull()
  })

  it('is heard over its loop, and coming from the place before', async () => {
    const { user, pair, unmount } = open()
    await user.keyboard('1')
    const loop = screen.getByRole('button', { name: 'Where the loop closes' })
    await user.click(loop)
    expect(loop.getAttribute('aria-pressed')).toBe('true')
    expect(pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/low-tide.mp3',
      at: 158,
      loops: true,
    })
    unmount()
    const later = open({ moment: 'storm' })
    await later.user.keyboard('1')
    await later.user.click(screen.getByRole('button', { name: 'Coming from the harbour at night' }))
    expect(later.pair[0].cue).toHaveBeenLastCalledWith({
      url: '/files/low-tide.mp3',
      at: 82,
      loops: false,
    })
  })

  it('shows its words by a key, and a press on their button settles nothing', async () => {
    const { user, onMoment } = open()
    await user.keyboard('1v')
    const words = screen.getByRole('button', { name: /^Its words/ })
    for (const code of ['Enter', 'Space']) expect(fireEvent.keyDown(words, { code })).toBe(true)
    expect(onMoment).not.toHaveBeenCalled()
    await user.keyboard('n')
    expect(screen.getByRole('region', { name: 'The words of “Low Tide”' })).toBeTruthy()
    await user.keyboard('n')
    expect(notes()).toBeTruthy()
  })

  it('is heard under the game, or alone', async () => {
    const { user } = open()
    const how = within(screen.getByRole('group', { name: 'How a song is heard' }))
    await user.keyboard('c')
    expect(how.getByRole('button', { name: 'The song alone' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    await user.click(how.getByRole('button', { name: /^Under the game/ }))
    expect(how.getByRole('button', { name: 'Under the game' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
  })
})

describe('the choice', () => {
  it('is put in, said in its order, and saved', async () => {
    const { user, chooseMusic } = open()
    await user.click(row('The Last Ferry').getByRole('button', { name: 'Keep The Last Ferry' }))
    await user.keyboard('1v')
    const pool = [ferry.file, tide.file]
    expect(row('Low Tide').getByRole('button', { name: 'Kept 2nd: Low Tide' }).textContent).toBe(
      'Kept 2nd',
    )
    expect(chooseMusic).toHaveBeenLastCalledWith('g', 'harbour', { pool, settled: false }, 1)
    await user.keyboard('{Backspace}')
    expect(row('Low Tide').getByRole('button', { name: 'Keep Low Tide' }).textContent).toBe('Keep')
  })

  it('settles the place and goes to the next one that has a song', async () => {
    const { user, onMoment } = open()
    await user.keyboard('{Enter}')
    expect(notice()).toBe('Keep a song first.')
    await user.keyboard('1{Enter}')
    expect(onMoment).toHaveBeenCalledWith('storm')
    expect(screen.getByText('Settled')).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Music 1 / 3' })).toBeTruthy()
  })

  it('is out of reach for who may only listen', async () => {
    const { user, chooseMusic } = open({ may: 'listens' })
    await user.keyboard('1v{Enter}')
    expect(chooseMusic).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /^Keep/ })).toBeNull()
    expect(within(bar()).getAllByRole('button')).toHaveLength(5)
  })
})

describe('the way out', () => {
  it('leads to the place before and the place after', async () => {
    const { user, onMoment } = open()
    await user.keyboard('[Comma]')
    expect(onMoment).not.toHaveBeenCalled()
    await user.keyboard('[Period]')
    expect(onMoment).toHaveBeenCalledWith('quiet')
  })

  it('leads to the whole round and to the other tabs', async () => {
    const { user, onRound, onTab } = open()
    await user.keyboard('b')
    expect(onRound).toHaveBeenCalledWith('harbour', 'evening')
    await user.click(screen.getByRole('tab', { name: 'Sounds 0 / 1' }))
    expect(onTab).toHaveBeenCalledWith('sounds')
  })
})
