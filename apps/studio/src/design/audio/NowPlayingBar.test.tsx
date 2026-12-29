// Rules: information-architecture.md (Audio player: the player at the bottom).
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createNowPlaying, type NowPlayingStore, type Track } from './nowPlaying'
import { NowPlayingBar } from './NowPlayingBar'
import { createVolume } from './volume'

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, 'paused', { value: false, configurable: true })
    this.dispatchEvent(new Event('play'))
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, 'paused', { value: true, configurable: true })
    this.dispatchEvent(new Event('pause'))
  })
})

const songs: Track[] = ['One', 'Two', 'Three'].map((name) => ({
  id: name,
  src: `/${name}.mp3`,
  title: `Song ${name}`,
  detail: '120 BPM · D major',
}))

const bar = (store: NowPlayingStore) =>
  render(<NowPlayingBar store={store} volume={createVolume(null)} />)

const audio = () => {
  const element = document.querySelector('audio')
  if (!element) throw new Error('no audio')
  return element
}

describe('the player at the bottom', () => {
  it('is absent until a song is played', () => {
    bar(createNowPlaying(null))
    expect(screen.queryByRole('region', { name: 'Now playing' })).toBeNull()
  })

  it('plays the song handed to it, says what it is, and pauses on request', async () => {
    const store = createNowPlaying(null)
    bar(store)
    act(() => store.play(songs, 0))
    expect(screen.getByRole('region', { name: 'Now playing' })).toBeTruthy()
    expect(screen.getByText('Song One')).toBeTruthy()
    expect(screen.getByText('120 BPM · D major')).toBeTruthy()
    expect(audio().getAttribute('src')).toBe('/One.mp3')
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Pause Song One' }))
    expect(store.read().playing).toBe(false)
    expect(screen.getByRole('button', { name: 'Play Song One' })).toBeTruthy()
  })

  it('plays the next song when one ends, unless Autoplay is off', async () => {
    const store = createNowPlaying(null)
    bar(store)
    act(() => store.play(songs, 0))
    act(() => {
      fireEvent.ended(audio())
    })
    expect(audio().getAttribute('src')).toBe('/Two.mp3')
    expect(store.read().playing).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Autoplay' }))
    expect(screen.getByRole('button', { name: 'Autoplay' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
    act(() => {
      fireEvent.ended(audio())
    })
    expect(audio().getAttribute('src')).toBe('/Two.mp3')
    expect(store.read().playing).toBe(false)
  })

  it('steps with Previous and Next, and Close empties it', async () => {
    const store = createNowPlaying(null)
    bar(store)
    act(() => store.play(songs, 1))
    await userEvent.click(screen.getByRole('button', { name: 'Next song' }))
    expect(screen.getByText('Song Three')).toBeTruthy()
    const next = screen.getByRole('button', { name: 'Next song' })
    expect(next.getAttribute('aria-disabled')).toBe('true')
    await userEvent.click(next)
    expect(screen.getByText('Song Three')).toBeTruthy()
    expect(document.activeElement).toBe(next)
    await userEvent.click(screen.getByRole('button', { name: 'Previous song' }))
    expect(screen.getByText('Song Two')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Close the player' }))
    expect(screen.queryByRole('region', { name: 'Now playing' })).toBeNull()
  })

  it('follows a pause it did not ask for, and ignores the one loading the next song makes', () => {
    const store = createNowPlaying(null)
    bar(store)
    act(() => store.play(songs, 0))
    // Loading the next song pauses the element after it was told to play again: not the maker's pause.
    act(() => {
      Object.defineProperty(audio(), 'paused', { value: false, configurable: true })
      fireEvent.pause(audio())
    })
    expect(store.read().playing).toBe(true)
    act(() => {
      audio().pause()
    })
    expect(store.read().playing).toBe(false)
  })

  it('has a scrubber and the studio volume', () => {
    const store = createNowPlaying(null)
    bar(store)
    act(() => store.play(songs, 0))
    Object.defineProperty(audio(), 'duration', { value: 90, configurable: true })
    fireEvent.loadedMetadata(audio())
    expect(screen.getByText('0:00 / 1:30')).toBeTruthy()
    fireEvent.change(screen.getByRole('slider', { name: 'Position in Song One' }), {
      target: { value: '45' },
    })
    expect(audio().currentTime).toBe(45)
    expect(screen.getByRole('slider', { name: 'Volume' })).toBeTruthy()
  })
})
