import { readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
/**
 * SVG runs from the command line (docs/specs/015-studio/playground.md, "SVG"): `playground svg make` turns a
 * picture into an SVG drawing on a studio worker and, with `--wait` or `--out`, waits for it and saves it;
 * `playground svg get` saves a finished one; `playground svg list` lists the account's runs.
 */
import { messageOf, sleep } from '../../src/shared/kernel'
import { PlaygroundAnswer, type PlaygroundSvg } from '../../src/shared/types/playground'
import { SvgTemperature } from '../../src/shared/types/svgDrawing'
import { StudioError, type StudioClient } from '../client/index'
import { operand, textFlag, usage, type Command, type CommandContext } from '../registry'

const API = '/api/v1/playground/svgs'
/** How often a wait reads the run: a drawing takes 30 s to 3 minutes. */
const POLL_MS = 5_000
/** How long a bare `--wait` waits: a first run on a worker sets the model up (about 10 minutes). */
const WAIT_DEFAULT_SECONDS = 900

const lineOf = (svg: PlaygroundSvg): string =>
  `${svg.id}  ${svg.status}  ${svg.modelId}  t=${svg.temperature}`

/** `--wait` in seconds: bare or implied by `--out`, the default; null without either. */
const waitSecondsOf = (context: CommandContext): number | null => {
  const wait = context.args.flags.wait
  if (wait === undefined) return textFlag(context, 'out') === null ? null : WAIT_DEFAULT_SECONDS
  const seconds = typeof wait === 'string' ? Number(wait) : WAIT_DEFAULT_SECONDS
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw usage(
      `--wait ${String(wait)} is no number of seconds`,
      'yarn studio playground svg make <picture> --wait 900',
    )
  }
  return seconds
}

/** Reads the run until it is done or failed, or `seconds` pass; a blip is read again. */
const settle = async (
  context: CommandContext,
  client: StudioClient,
  id: string,
  seconds: number,
): Promise<PlaygroundSvg> => {
  const until = Date.now() + seconds * 1000
  let said = ''
  for (;;) {
    try {
      const { svg } = await client.getJson(`${API}/${encodeURIComponent(id)}`, PlaygroundAnswer.svg)
      if (svg.status === 'done') return svg
      if (svg.status === 'failed') {
        throw new StudioError(
          'unexpected',
          `SVG run ${id} failed: ${svg.error ?? 'no reason given'}`,
          {
            fix: 'yarn studio playground svg list',
          },
        )
      }
      if (svg.status !== said) context.say(`  waiting: ${(said = svg.status)}`)
    } catch (error) {
      if (!(error instanceof StudioError) || error.kind !== 'network') throw error
      // A blip while waiting is not the run failing (agent-access.md, The studio CLI).
      context.say(`  the studio could not be read (${messageOf(error)}); reading again`)
    }
    if (Date.now() >= until) {
      throw new StudioError('unexpected', `SVG run ${id} is not done after ${seconds}s`, {
        fix: `yarn studio playground svg get ${id} --out <file> once it is done`,
      })
    }
    await sleep(POLL_MS)
  }
}

const saveDrawing = async (client: StudioClient, svg: PlaygroundSvg, out: string) => {
  if (svg.drawingPath === null) {
    throw new StudioError('conflict', `SVG run ${svg.id} is ${svg.status}, with no drawing yet`, {
      fix: `yarn studio playground svg make <picture> --wait, or wait for ${svg.id}`,
    })
  }
  await writeFile(out, await client.download(svg.drawingPath))
}

const readPicture = async (path: string): Promise<File> => {
  try {
    return new File([await readFile(path)], basename(path))
  } catch (error) {
    throw usage(
      `Could not read the picture ${path} (${messageOf(error)})`,
      'give a readable PNG, JPEG or WebP',
    )
  }
}

const makeCommand: Command = {
  path: ['playground', 'svg', 'make'],
  usage: '<picture> [--temperature t] [--out file] (help lists the rest)',
  summary: 'turn a picture into an SVG drawing on a worker',
  flags: {
    temperature: '0 (default, greedy: flat art, icons, diagrams) to 1; 0.5 to 0.8 suits photos',
    model: 'the svg model (default: the first enabled, unlimited-svg)',
    wait: `wait for the drawing (default ${WAIT_DEFAULT_SECONDS}s; --out implies it)`,
    out: 'where to save the drawing',
  },
  run: async (context) => {
    const path = operand(context, makeCommand, 0, 'picture')
    const temperatureText = textFlag(context, 'temperature')
    const temperature = SvgTemperature.fromField(temperatureText)
    if (!temperature.ok) {
      throw usage(
        `--temperature ${temperatureText ?? ''} is not ${temperature.violation.message}`,
        `yarn studio playground svg make ${path} --temperature 0.6`,
      )
    }
    const waitSeconds = waitSecondsOf(context)
    const model = textFlag(context, 'model')
    const form = new FormData()
    form.set('file', await readPicture(path))
    if (temperatureText !== null) form.set('temperature', temperatureText)
    if (model !== null) form.set('modelId', model)
    const client = context.client()
    const { svg } = await client.postMultipart(API, form, PlaygroundAnswer.svg)
    if (waitSeconds === null) return { lines: [lineOf(svg)], json: { svg } }
    const done = await settle(context, client, svg.id, waitSeconds)
    const out = textFlag(context, 'out')
    if (out !== null) await saveDrawing(client, done, out)
    return {
      lines: [lineOf(done), ...(out === null ? [] : [`saved   ${out}`])],
      json: { svg: done, saved: out },
    }
  },
}

const getCommand: Command = {
  path: ['playground', 'svg', 'get'],
  usage: '<id> --out <file>',
  summary: "save a finished SVG run's drawing",
  flags: { out: 'where to save the drawing' },
  run: async (context) => {
    const id = operand(context, getCommand, 0, 'id')
    const out = textFlag(context, 'out')
    if (out === null)
      throw usage('--out is needed', `yarn studio playground svg get ${id} --out drawing.svg`)
    const client = context.client()
    const { svg } = await client.getJson(`${API}/${encodeURIComponent(id)}`, PlaygroundAnswer.svg)
    await saveDrawing(client, svg, out)
    return { lines: [lineOf(svg), `saved   ${out}`], json: { svg, saved: out } }
  },
}

const listCommand: Command = {
  path: ['playground', 'svg', 'list'],
  usage: '',
  summary: "the account's SVG runs, newest first",
  run: async (context) => {
    const { svgs } = await context.client().getJson(API, PlaygroundAnswer.svgs)
    return {
      lines: svgs.map((svg) => (svg.error === null ? lineOf(svg) : `${lineOf(svg)}  ${svg.error}`)),
      json: { svgs },
    }
  },
}

export const playgroundSvgCommands: ReadonlyArray<Command> = [makeCommand, getCommand, listCommand]
