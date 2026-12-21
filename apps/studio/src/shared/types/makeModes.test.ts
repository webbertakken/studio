import { describe, expect, it } from 'vitest'
import { MakeModes, type MakeModeFacts } from './playground'

const nothing: MakeModeFacts = {
  roleDefaults: { generate: null, change: null, remove: null },
  enabledModelKinds: new Set(),
  elevenLabsKey: false,
  apiframeKey: false,
}

describe('MakeModes', () => {
  it('lists every mode as needing setup when nothing can run (IA, Make: a mode shows only when it can run)', () => {
    expect(MakeModes.of(nothing)).toEqual({
      ready: [],
      needsSetup: ['image', 'edit', 'svg', '3d', 'sound', 'music'],
    })
  })

  it('readies each mode by its own fact (IA, Make: GET /playground/modes)', () => {
    const modes = MakeModes.of({
      roleDefaults: { generate: 'flux', change: 'kontext', remove: null },
      enabledModelKinds: new Set(['svg']),
      elevenLabsKey: true,
      apiframeKey: true,
    })
    expect(modes).toEqual({ ready: ['image', 'edit', 'svg', 'sound', 'music'], needsSetup: ['3d'] })
  })

  it('readies 3D by an enabled mesh model (IA, Make: 3D)', () => {
    const modes = MakeModes.of({ ...nothing, enabledModelKinds: new Set(['mesh']) })

    expect(modes.ready).toEqual(['3d'])
    expect(MakeModes.shown('3d', modes)).toBe('3d')
  })

  it('readies Sound by a sound model without the ElevenLabs key', () => {
    const modes = MakeModes.of({ ...nothing, enabledModelKinds: new Set(['sound']) })
    expect(modes.ready).toEqual(['sound'])
  })

  it('shows the asked mode only when it can run, else Image (IA, Make: the mode in the address)', () => {
    const modes = { ready: ['image', 'edit'] as const, needsSetup: ['music'] as const }
    expect(MakeModes.shown('edit', modes)).toBe('edit')
    expect(MakeModes.shown('music', modes)).toBe('image')
    expect(MakeModes.shown('nonsense', modes)).toBe('image')
    expect(MakeModes.shown(undefined, modes)).toBe('image')
  })
})
