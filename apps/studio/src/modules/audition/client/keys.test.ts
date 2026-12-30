// Rules: audition.md, Sounds: the table of keys. A key does nothing with Ctrl, Alt or Meta held.
import { describe, expect, it } from 'vitest'
import { HAND_PLACES, Keys, SONG_PLACES } from './keys'

const press = (code: string, held: Partial<KeyboardEvent> = {}) =>
  Keys.read({ code, ctrlKey: false, altKey: false, metaKey: false, ...held })

describe('the keyboard', () => {
  it('plays the thirty by where a key lies, row by row', () => {
    expect(
      ['Digit1', 'Digit0', 'KeyQ', 'KeyP', 'KeyA', 'Semicolon'].map((code) => press(code)),
    ).toEqual([0, 9, 10, 19, 20, 29])
    expect([0, 9, 10, 29, 30].map(Keys.labelOf)).toEqual(['1', '0', 'Q', ';', null])
  })

  it('does what is done with the sound in hand', () => {
    const codes = ['Space', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'Enter', 'Backspace', 'KeyB']
    expect(codes.map((code) => press(code))).toEqual([
      'all',
      'back',
      'on',
      'today',
      'pool',
      'settle',
      'undo',
      'round',
    ])
  })

  it('goes from moment to moment, and to what can be read and said', () => {
    const codes = ['Comma', 'Period', 'Slash', 'KeyN', 'KeyM']
    expect(codes.map((code) => press(code))).toEqual(['before', 'after', 'wish', 'words', 'left'])
    const [more, ...reasons] = ['KeyL', 'KeyA', 'KeyS', 'KeyD', 'KeyF'].map((code) => press(code))
    expect(more).toBe(HAND_PLACES.more)
    expect(reasons).toEqual(HAND_PLACES.refuse)
  })

  it('hears a song in short, and from its loudest part', () => {
    expect(['KeyK', 'KeyL'].map((code) => press(code))).toEqual([
      SONG_PLACES.short,
      SONG_PLACES.loudest,
    ])
  })

  it('leaves the browser its own keys', () => {
    for (const held of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }])
      expect([press('KeyC', held), press('Digit1', held)]).toEqual([null, null])
    expect(press('KeyG', { shiftKey: true })).toBe(24)
    expect(press('Slash', { ctrlKey: true })).toBeNull()
    expect(press('F5')).toBeNull()
  })
})
