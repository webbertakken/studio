// Rules: information-architecture.md (Audio player: the player at the bottom).
import { describe, expect, it, vi } from 'vitest'
import { createNowPlaying, type Track } from './nowPlaying'
import type { VolumeStorage } from './volume'

const track = (id: string): Track => ({ id, src: `/${id}.mp3`, title: `Song ${id}` })
const songs = ['a', 'b', 'c'].map(track)

const memory = (stored: Record<string, string> = {}): VolumeStorage => ({
  getItem: (key) => stored[key] ?? null,
  setItem: (key, value) => {
    stored[key] = value
  },
})

describe('the player at the bottom', () => {
  it('holds nothing until a song is played', () => {
    const now = createNowPlaying(memory())
    expect(now.read().current).toBeNull()
    expect(now.read().playing).toBe(false)
  })

  it('plays the chosen song of a list, then the next ones in order', () => {
    const now = createNowPlaying(memory())
    now.play(songs, 1)
    expect(now.read()).toMatchObject({ current: songs[1], playing: true })
    now.ended()
    expect(now.read()).toMatchObject({ current: songs[2], playing: true })
    now.ended()
    // The last song ended: it stays, stopped.
    expect(now.read()).toMatchObject({ current: songs[2], playing: false })
  })

  it('stops after one song when autoplay is off, and keeps that for the next visit', () => {
    const storage = memory()
    const now = createNowPlaying(storage)
    expect(now.read().autoplay).toBe(true)
    now.setAutoplay(false)
    now.play(songs, 0)
    now.ended()
    expect(now.read()).toMatchObject({ current: songs[0], playing: false })
    expect(createNowPlaying(storage).read().autoplay).toBe(false)
  })

  it('steps to the next and the previous song, and not past either end', () => {
    const now = createNowPlaying(memory())
    now.play(songs, 0)
    expect(now.read().hasPrevious).toBe(false)
    now.next()
    expect(now.read()).toMatchObject({ current: songs[1], hasPrevious: true, hasNext: true })
    now.next()
    now.next()
    expect(now.read()).toMatchObject({ current: songs[2], hasNext: false })
    now.previous()
    expect(now.read().current).toBe(songs[1])
  })

  it('pauses and resumes the song it holds, and is emptied by Close', () => {
    const now = createNowPlaying(memory())
    now.play(songs, 0)
    now.toggle()
    expect(now.read().playing).toBe(false)
    now.toggle()
    expect(now.read().playing).toBe(true)
    now.close()
    expect(now.read()).toMatchObject({ current: null, playing: false })
  })

  it('follows what the audio itself did (another player took over, a media key)', () => {
    const now = createNowPlaying(memory())
    now.play(songs, 0)
    now.heard(false)
    expect(now.read().playing).toBe(false)
  })

  it('tells its listeners of every change', () => {
    const now = createNowPlaying(memory())
    const heard = vi.fn()
    const stop = now.subscribe(heard)
    now.play(songs, 0)
    now.toggle()
    stop()
    now.toggle()
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('ignores a song outside the list', () => {
    const now = createNowPlaying(memory())
    now.play(songs, 7)
    expect(now.read().current).toBeNull()
  })
})
