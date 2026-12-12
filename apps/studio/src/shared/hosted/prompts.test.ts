import { describe, expect, it } from 'vitest'
import {
  boxRowsPrompt,
  fillPrompt,
  gridOf,
  instructionPrompt,
  locationWords,
  removalInstruction,
} from './prompts'

const mugBox = { left: 0.1, top: 0.1, right: 0.2, bottom: 0.25 }

describe('locationWords', () => {
  it('names the third of the picture a box sits in', () => {
    expect(locationWords(mugBox)).toBe('the top left')
    expect(locationWords({ left: 0.4, top: 0.4, right: 0.6, bottom: 0.6 })).toBe('the centre')
    expect(locationWords({ left: 0.7, top: 0.4, right: 0.9, bottom: 0.6 })).toBe('the middle right')
    expect(locationWords({ left: 0.4, top: 0.7, right: 0.6, bottom: 0.9 })).toBe(
      'the bottom middle',
    )
  })
})

describe('removalInstruction', () => {
  it('asks to remove the named object', () => {
    expect(removalInstruction('  blue   mug ')).toBe('remove the blue mug')
  })

  it('refuses a removal with no object name', () => {
    expect(() => removalInstruction('  ')).toThrow('Name the object to remove')
  })
})

describe('instructionPrompt', () => {
  it('says the benchmark single-ask words', () => {
    expect(instructionPrompt('remove the blue mug.', mugBox)).toBe(
      'Make exactly this one change to the picture: remove the blue mug (in the top left of the picture). ' +
        'Everything else stays exactly as it is: every other object, the background, the colours, ' +
        'the lighting, the framing and the camera viewpoint.',
    )
  })
})

describe('boxRowsPrompt', () => {
  it('sends one box row on the 1000 grid, without a target for a removal', () => {
    const prompt = boxRowsPrompt('removal', 'remove the blue mug', mugBox)
    expect(
      prompt.startsWith('In <ref_image_0>, make exactly these changes: remove the blue mug. '),
    ).toBe(true)
    expect(prompt).toContain(
      JSON.stringify([
        {
          id: 'difference',
          from: 'ref_image_0',
          src_bbox: [100, 100, 250, 200],
          tgt_bbox: null,
          desc: 'remove the blue mug',
        },
      ]),
    )
  })

  it('keeps a change in its own box', () => {
    const prompt = boxRowsPrompt('edit', 'open the drawer', mugBox)
    expect(prompt).toContain('"src_bbox":[100,100,250,200],"tgt_bbox":[100,100,250,200]')
  })

  it('rounds edges to the grid', () => {
    expect(gridOf({ left: 0.1234, top: 0.0006, right: 0.5, bottom: 0.9999 })).toEqual([
      1, 123, 1000, 500,
    ])
  })
})

describe('fillPrompt', () => {
  it('names the revealed surface for a removal, never the object', () => {
    expect(fillPrompt('removal', 'remove the blue mug')).toBe(
      'the plain surface around it, continued plainly with nothing standing on it. ' +
        'Same style, lighting, perspective and scale as the surrounding picture.',
    )
  })

  it('names the change for an edit', () => {
    expect(fillPrompt('edit', 'a red mug;')).toBe(
      'a red mug. Same style, lighting, perspective and scale as the surrounding picture.',
    )
  })
})
