import { describe, expect, it } from 'vitest'
import { stringContaining } from '../kernel/testing'
import { bflBody, HostedRequestError, replicateInput, type HostedRequestInput } from './requests'
import { hostedRouteOf, PRODUCTION_ROUTES, type HostedRoute } from './routes'

const route = (modelId: string): HostedRoute => {
  const found = PRODUCTION_ROUTES[modelId]
  if (found?.kind !== 'hosted') throw new Error(`${modelId} is not hosted`)
  return found
}

const removal: HostedRequestInput = {
  mode: 'removal',
  box: { left: 0.1, top: 0.1, right: 0.2, bottom: 0.25 },
  instruction: 'remove the blue mug',
  prompt: null,
  seed: 7,
}
const change: HostedRequestInput = { ...removal, mode: 'edit', instruction: 'open the drawer' }
const generate: HostedRequestInput = {
  mode: 'generate',
  box: null,
  instruction: null,
  prompt: 'a busy harbour',
  seed: 7,
}
const pictures = { image: 'BASE64', mask: 'MASK64' }

describe('bflBody', () => {
  it('sends FLUX 3 the base and one box row at 1k without grounding', () => {
    const body = bflBody(route('flux-3'), removal, pictures)
    expect(body).toMatchObject({ images: ['BASE64'], resolution: '1k', grounding: false })
    expect(String(body.prompt)).toContain('"tgt_bbox":null')
  })

  it('asks FLUX 3 for a 4:3 base when generating', () => {
    expect(bflBody(route('flux-3'), generate, { image: null, mask: null })).toEqual({
      prompt: 'a busy harbour',
      aspect_ratio: '4:3',
      resolution: '1k',
      grounding: false,
    })
  })

  it('sends FLUX.2 the instruction prompt and the base', () => {
    const body = bflBody(route('flux2-klein-9b'), change, pictures)
    expect(body).toEqual({
      prompt: stringContaining('Make exactly this one change to the picture: open the drawer'),
      input_image: 'BASE64',
      seed: 7,
      output_format: 'png',
    })
  })

  it('sizes a FLUX.2 base and gives Kontext an aspect ratio', () => {
    expect(bflBody(route('flux2-klein-4b-api'), generate, pictures)).toMatchObject({
      width: 1184,
      height: 880,
    })
    expect(bflBody(route('flux-kontext-pro'), generate, pictures)).toMatchObject({
      aspect_ratio: '4:3',
    })
  })

  it('gives Fill the mask and the revealed surface', () => {
    expect(bflBody(route('flux-fill-pro'), removal, pictures)).toEqual({
      image: 'BASE64',
      mask: 'MASK64',
      prompt: stringContaining('the plain surface around it'),
      seed: 7,
      output_format: 'png',
    })
  })

  it('gives Erase the mask only', () => {
    expect(bflBody(route('flux-erase'), removal, pictures)).toEqual({
      image: 'BASE64',
      mask: 'MASK64',
      dilate_pixels: 10,
      seed: 7,
      output_format: 'png',
    })
  })

  it('refuses what a route cannot make', () => {
    expect(() => bflBody(route('flux-erase'), change, pictures)).toThrow(HostedRequestError)
    expect(() => bflBody(route('flux-fill-pro'), removal, { image: 'BASE64', mask: null })).toThrow(
      'flux-pro-1.0-fill needs the mask',
    )
    expect(() => bflBody(route('flux-3'), { ...removal, box: null }, pictures)).toThrow(
      'flux-3-image needs a box',
    )
    expect(() => bflBody(route('flux-3'), { ...generate, prompt: '' }, pictures)).toThrow(
      'flux-3-image needs a prompt',
    )
  })
})

describe('replicateInput', () => {
  it('gives Nano Banana the instruction and the uploaded base at 1K', () => {
    expect(replicateInput(route('gemini-nano-banana-2-1'), removal, 'https://files/base')).toEqual({
      prompt: stringContaining('remove the blue mug (in the top left of the picture)'),
      resolution: '1K',
      output_format: 'png',
      image_input: ['https://files/base'],
      aspect_ratio: 'match_input_image',
    })
  })

  it('asks Nano Banana for a 4:3 base when generating', () => {
    expect(replicateInput(route('gemini-nano-banana-2-1'), generate, null)).toEqual({
      prompt: 'a busy harbour',
      resolution: '1K',
      output_format: 'png',
      aspect_ratio: '4:3',
    })
  })

  it('asks Nano Banana 3 as it asks Nano Banana 2.1', () => {
    expect(replicateInput(route('gemini-nano-banana-3'), generate, null)).toEqual({
      prompt: 'a busy harbour',
      resolution: '1K',
      output_format: 'png',
      aspect_ratio: '4:3',
    })
  })

  it('gives Qwen Image Edit the base as a list and a seed', () => {
    expect(
      replicateInput(route('qwen-image-edit-2511-replicate'), change, 'https://files/b'),
    ).toEqual({
      prompt: stringContaining('open the drawer'),
      image: ['https://files/b'],
      aspect_ratio: 'match_input_image',
      output_format: 'png',
      seed: 7,
    })
  })

  it('gives GPT Image 2.5 Flare the base at low quality, as the bench measured it', () => {
    expect(replicateInput(route('gpt-image-2-5-flare'), removal, 'https://files/base')).toEqual({
      prompt: stringContaining('remove the blue mug (in the top left of the picture)'),
      quality: 'low',
      aspect_ratio: '4:3',
      background: 'opaque',
      moderation: 'low',
      output_format: 'png',
      number_of_images: 1,
      input_images: ['https://files/base'],
    })
    expect(replicateInput(route('gpt-image-2-5-flare'), generate, null)).not.toHaveProperty(
      'input_images',
    )
  })

  it('refuses a mode, a missing base or an unknown model', () => {
    expect(() => replicateInput(route('qwen-image-edit-2511-replicate'), generate, null)).toThrow(
      'does not take generate',
    )
    expect(() => replicateInput(route('gemini-nano-banana-2-1'), removal, null)).toThrow(
      'needs the base picture',
    )
    const unknown = { ...hostedRouteOf('gemini-nano-banana-2-1', 'edit')!, endpoint: 'x/y' }
    expect(() => replicateInput(unknown, change, 'u')).toThrow('no Replicate input shape for x/y')
  })
})
