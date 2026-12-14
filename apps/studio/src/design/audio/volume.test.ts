// Rules: information-architecture.md (Audio player).
import { describe, expect, it, vi } from 'vitest'
import { createVolume, DEFAULT_VOLUME, type VolumeStorage } from './volume'

const memory = (stored: Record<string, string> = {}): VolumeStorage => ({
  getItem: (key) => stored[key] ?? null,
  setItem: (key, value) => {
    stored[key] = value
  },
})

describe('the studio volume', () => {
  it('starts at its default, unmuted, when nothing is kept', () => {
    expect(createVolume(memory()).read()).toEqual({ level: DEFAULT_VOLUME, muted: false })
  })

  it('keeps the level and the mute for the next visit', () => {
    const storage = memory()
    const volume = createVolume(storage)
    volume.setLevel(0.35)
    volume.setMuted(true)
    expect(createVolume(storage).read()).toEqual({ level: 0.35, muted: true })
  })

  it('reads a kept value it cannot use as the default', () => {
    expect(createVolume(memory({ 'studio.volume': 'loud' })).read().level).toBe(DEFAULT_VOLUME)
    expect(createVolume(memory({ 'studio.volume': '7' })).read().level).toBe(1)
  })

  it('holds the level between silence and full', () => {
    const volume = createVolume(memory())
    volume.setLevel(-1)
    expect(volume.read().level).toBe(0)
    volume.setLevel(2)
    expect(volume.read().level).toBe(1)
  })

  it('unmutes when the level is raised, and tells every player once per change', () => {
    const volume = createVolume(memory())
    const heard = vi.fn()
    const stop = volume.subscribe(heard)
    volume.setMuted(true)
    volume.setLevel(0.5)
    expect(volume.read()).toEqual({ level: 0.5, muted: false })
    expect(heard).toHaveBeenCalledTimes(2)
    stop()
    volume.setLevel(0.6)
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('works without storage (a private window that refuses it)', () => {
    const refusing: VolumeStorage = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      },
    }
    const volume = createVolume(refusing)
    volume.setLevel(0.2)
    expect(volume.read().level).toBe(0.2)
  })
})
