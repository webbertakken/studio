// Rules: information-architecture.md (Audio player).
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AudioPlayer, clockWords } from './AudioPlayer'
import { createVolume, type VolumeStore } from './volume'

// jsdom plays nothing: play and pause say so, as a browser does, through their events.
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

const volume = (): VolumeStore => createVolume(null)

const audios = () => Array.from(document.querySelectorAll('audio'))

const lasts = (element: HTMLAudioElement, seconds: number) => {
  Object.defineProperty(element, 'duration', { value: seconds, configurable: true })
  fireEvent.loadedMetadata(element)
}

describe('the audio player', () => {
  it('plays and pauses, saying where it is and how long the take lasts', async () => {
    render(<AudioPlayer src="/a.mp3" title="Harbour song" volume={volume()} />)
    const [element] = audios()
    if (!element) throw new Error('no audio')
    lasts(element, 65)
    expect(screen.getByText('0:00 / 1:05')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Play Harbour song' }))
    expect(screen.getByRole('button', { name: 'Pause Harbour song' })).toBeTruthy()
    element.currentTime = 12
    fireEvent.timeUpdate(element)
    expect(screen.getByText('0:12 / 1:05')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Pause Harbour song' }))
    expect(screen.getByRole('button', { name: 'Play Harbour song' })).toBeTruthy()
  })

  it('moves to where the scrubber is set', () => {
    render(<AudioPlayer src="/a.mp3" title="Harbour song" volume={volume()} />)
    const [element] = audios()
    if (!element) throw new Error('no audio')
    lasts(element, 60)
    const seek = screen.getByRole('slider', { name: 'Position in Harbour song' })
    fireEvent.change(seek, { target: { value: '30' } })
    expect(element.currentTime).toBe(30)
    expect(seek.getAttribute('aria-valuetext')).toBe('0:30 of 1:00')
  })

  it('in a row is a Play pill until played, then opens its scrubber and volume', async () => {
    render(<AudioPlayer src="/a.mp3" title="Coin" compact volume={volume()} />)
    expect(screen.queryByRole('slider')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Play Coin' }))
    expect(screen.getByRole('slider', { name: 'Position in Coin' })).toBeTruthy()
    expect(screen.getByRole('slider', { name: 'Volume' })).toBeTruthy()
  })

  it('plays every take at the one studio volume, and a mute silences them all', async () => {
    const shared = volume()
    render(
      <>
        <AudioPlayer src="/a.mp3" title="A" volume={shared} />
        <AudioPlayer src="/b.mp3" title="B" volume={shared} />
      </>,
    )
    const [first, second] = screen.getAllByRole('slider', { name: 'Volume' })
    if (!first || !second) throw new Error('no volume')
    fireEvent.change(first, { target: { value: '0.3' } })
    expect(audios().map((element) => element.volume)).toEqual([0.3, 0.3])
    expect(second.getAttribute('aria-valuetext')).toBe('30 %')
    await userEvent.click(screen.getByRole('button', { name: 'Mute B' }))
    expect(audios().every((element) => element.muted)).toBe(true)
    expect(screen.getByRole('button', { name: 'Unmute A' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    fireEvent.change(first, { target: { value: '0.6' } })
    expect(audios().some((element) => element.muted)).toBe(false)
  })

  it('plays one take at a time', async () => {
    render(
      <>
        <AudioPlayer src="/a.mp3" title="A" volume={volume()} />
        <AudioPlayer src="/b.mp3" title="B" volume={volume()} />
      </>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Play A' }))
    await userEvent.click(screen.getByRole('button', { name: 'Play B' }))
    expect(screen.getByRole('button', { name: 'Play A' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Pause B' })).toBeTruthy()
  })

  it('says when a take cannot be played', async () => {
    render(<AudioPlayer src="/gone.mp3" title="Gone" volume={volume()} />)
    const [element] = audios()
    if (!element) throw new Error('no audio')
    await act(async () => {
      fireEvent.error(element)
    })
    expect(screen.getByText('Cannot play')).toBeTruthy()
  })
})

describe('the clock', () => {
  it('reads minutes and seconds, hours past an hour, and dashes while unknown', () => {
    expect(clockWords(0)).toBe('0:00')
    expect(clockWords(59.9)).toBe('0:59')
    expect(clockWords(600)).toBe('10:00')
    expect(clockWords(3725)).toBe('1:02:05')
    expect(clockWords(Number.NaN)).toBe('-:--')
  })
})
