/**
 * The JSON a hosted route is sent for one difference or one base picture
 * (docs/specs/015-studio/hosted-models.md, "Requests"), from the BFL OpenAPI and
 * Replicate's official model schemas read on 7 October 2026. Pure: the provider clients add the
 * pictures' bytes or addresses and send it.
 */

import { unreachable } from '../kernel'
import type { FtdBenchMode } from '../types/ftdBench'
import { boxRowsPrompt, fillPrompt, instructionPrompt, type HostedBox } from './prompts'
import type { HostedRoute } from './routes'

export type HostedRequestInput = {
  readonly mode: FtdBenchMode
  /** The selection's bounding box (removal and edit). */
  readonly box: HostedBox | null
  /** What to do in the box: "remove the <object>" or the change instruction. */
  readonly instruction: string | null
  /** The base picture's prompt (generate). */
  readonly prompt: string | null
  readonly seed: number
}

/** A request the route cannot make; nothing was sent. */
export class HostedRequestError extends Error {
  readonly reason = 'invalid-request' as const
}

/** The 4:3 size of a generated base, multiples of 16 (the bench's `BFL_GENERATE_SIZE`). */
const BFL_GENERATE_SIZE = { width: 1184, height: 880 } as const

const need = <T>(value: T | null, what: string, route: HostedRoute): T => {
  if (value === null || value === '') {
    throw new HostedRequestError(`${route.endpoint} needs ${what}`)
  }
  return value
}

const takes = (route: HostedRoute, mode: FtdBenchMode): void => {
  if (!route.modes.includes(mode)) {
    throw new HostedRequestError(`${route.endpoint} does not take ${mode}`)
  }
}

const differenceParts = (route: HostedRoute, input: HostedRequestInput) => ({
  box: need(input.box, 'a box', route),
  instruction: need(input.instruction, 'an instruction', route),
})

/** The BFL body; `image` and `mask` are base64 (no data: prefix). */
export const bflBody = (
  route: HostedRoute,
  input: HostedRequestInput,
  pictures: { readonly image: string | null; readonly mask: string | null },
): Record<string, unknown> => {
  takes(route, input.mode)
  const generate = input.mode === 'generate'
  const prompt = () => need(input.prompt, 'a prompt', route)
  const image = () => need(pictures.image, 'the base picture', route)
  const mask = () => need(pictures.mask, 'the mask', route)
  switch (route.shape) {
    case 'boxRows': {
      if (generate)
        return { prompt: prompt(), aspect_ratio: '4:3', resolution: '1k', grounding: false }
      const { box, instruction } = differenceParts(route, input)
      return {
        prompt: boxRowsPrompt(input.mode, instruction, box),
        images: [image()],
        resolution: '1k',
        grounding: false,
      }
    }
    case 'instruction': {
      const kontext = route.endpoint.startsWith('flux-kontext-')
      if (generate) {
        return kontext
          ? { prompt: prompt(), aspect_ratio: '4:3', seed: input.seed, output_format: 'png' }
          : { prompt: prompt(), ...BFL_GENERATE_SIZE, seed: input.seed, output_format: 'png' }
      }
      const { box, instruction } = differenceParts(route, input)
      return {
        prompt: instructionPrompt(instruction, box),
        input_image: image(),
        seed: input.seed,
        output_format: 'png',
      }
    }
    case 'maskedFill': {
      const { instruction } = differenceParts(route, input)
      return {
        image: image(),
        mask: mask(),
        prompt: fillPrompt(input.mode, instruction),
        seed: input.seed,
        output_format: 'png',
      }
    }
    case 'maskedErase':
      return {
        image: image(),
        mask: mask(),
        dilate_pixels: 10,
        seed: input.seed,
        output_format: 'png',
      }
    default:
      return unreachable(route.shape)
  }
}

/** The Replicate `input`; `imageUrl` is the base picture's uploaded file address. */
export const replicateInput = (
  route: HostedRoute,
  input: HostedRequestInput,
  imageUrl: string | null,
): Record<string, unknown> => {
  takes(route, input.mode)
  const generate = input.mode === 'generate'
  const prompt = generate
    ? need(input.prompt, 'a prompt', route)
    : (() => {
        const { box, instruction } = differenceParts(route, input)
        return instructionPrompt(instruction, box)
      })()
  const image = () => need(imageUrl, 'the base picture', route)
  if (route.endpoint.startsWith('google/nano-banana')) {
    return {
      prompt,
      resolution: '1K',
      output_format: 'png',
      ...(generate
        ? { aspect_ratio: '4:3' }
        : { image_input: [image()], aspect_ratio: 'match_input_image' }),
    }
  }
  if (route.endpoint.startsWith('qwen/qwen-image-edit')) {
    return {
      prompt,
      image: [image()],
      aspect_ratio: 'match_input_image',
      output_format: 'png',
      seed: input.seed,
    }
  }
  if (route.endpoint.startsWith('openai/gpt-image')) {
    return {
      prompt,
      quality: 'low',
      aspect_ratio: '4:3',
      background: 'opaque',
      moderation: 'low',
      output_format: 'png',
      number_of_images: 1,
      ...(generate ? {} : { input_images: [image()] }),
    }
  }
  throw new HostedRequestError(`no Replicate input shape for ${route.endpoint}`)
}
