/**
 * The Playground's SVG runs (docs/specs/015-studio/playground.md, "SVG"): an account's runs of an svg model on a
 * picture. A run queues one `svg` job for the studio workers with the picture as its run input, and is settled
 * on read once the job is done (its drawing stored under `__prototype__/svg/<runId>` as opaque bytes) or failed.
 * Its drawing is answered to its owner only, sandboxed and as a download.
 */

import { Hono, type Context } from 'hono'
import { readLatestAsset } from '../../../../server/shared/readLatestAsset'
import { messageOf, PictureFormat } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import { PLAYGROUND_PROJECT_ID } from '../../../../shared/types/playground'
import { SVG_EXTENSION, SvgTemperature } from '../../../../shared/types/svgDrawing'
import { runInputKey, runInputUrl } from '../../../generation/server/roles/runRole'
import { PictureRunOutcome, uploadedPicture } from './pictureRuns'
import { svgViewOf, type StoredPlaygroundSvg } from './svgRepository'
import type { PlaygroundApp } from './types'

const GAME = PLAYGROUND_PROJECT_ID

/** How a drawing is answered: as SVG, but sandboxed, never sniffed, and saved rather than shown. */
const DRAWING_HEADERS = {
  'Content-Type': 'image/svg+xml; charset=utf-8',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'private, max-age=31536000, immutable',
} as const

/** Where a run's drawing lands: the completion route's `<game>/<kind>/<jobId>`. */
const svgAssetKey = (id: string): string => `${GAME}/svg/${id}`

/** A run brought up to its job (`PictureRunOutcome.follow`); the run as it now stands. */
const settled = async (
  c: Context<PlaygroundApp>,
  svg: StoredPlaygroundSvg,
): Promise<StoredPlaygroundSvg> => {
  if (svg.status === 'done') return svg
  const job = await c.get('svgDependencies').readJob(svg.id)
  const change = PictureRunOutcome.follow(svg.status, job, svgAssetKey(svg.id))
  if (!change) return svg
  const settledAt = change.status === 'pending' ? null : c.get('now')()
  if (await c.get('svgRepository').follow(svg.id, svg.status, { ...change, settledAt })) {
    telemetry.trace('playground', change.status === 'pending' ? 'svg run again' : 'svg settled', {
      svgId: svg.id,
      modelId: svg.modelId,
      temperature: svg.temperature,
      from: svg.status,
      status: change.status,
      error: change.error,
    })
  }
  return { ...svg, ...change, settledAt }
}

const textOf = (value: File | string | null): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null

/** The run's model: the named one if enabled, else the first enabled one; why not, otherwise. */
const chosenModel = async (
  c: Context<PlaygroundApp>,
  named: string | null,
): Promise<{ readonly id: string } | { readonly error: string; readonly status: 400 | 503 }> => {
  const models = await c.get('svgDependencies').models()
  if (named !== null) {
    return models.some((model) => model.id === named)
      ? { id: named }
      : { error: `"${named}" is not an enabled SVG model`, status: 400 }
  }
  const [first] = models
  if (first) return { id: first.id }
  telemetry.degraded('playground', 'svg refused: no svg model enabled', {})
  return { error: 'no SVG model is enabled in the studio registry', status: 503 }
}

export const svgRoutes = new Hono<PlaygroundApp>()
  .use('/svgs')
  .use('/svgs/*')

  // The account's runs, newest first; pending runs whose job ended are settled first.
  .get('/svgs', async (c) => {
    const stored = await c.get('svgRepository').list(c.get('uid'))
    const svgs = await Promise.all(stored.map((svg) => settled(c, svg)))
    return c.json({ svgs: svgs.map(svgViewOf) })
  })

  // Turn a picture into a drawing (multipart: `file`, the picture; optional `modelId` and `temperature`).
  .post('/svgs', async (c) => {
    const form = await c.req.formData()
    const picture = await uploadedPicture(form.get('file'))
    if (!picture.ok) return c.json({ error: picture.error }, picture.status)
    const temperature = SvgTemperature.fromField(textOf(form.get('temperature')))
    if (!temperature.ok) return c.json({ error: temperature.violation.message }, 400)
    const model = await chosenModel(c, textOf(form.get('modelId')))
    if ('error' in model) return c.json({ error: model.error }, model.status)
    const dependencies = c.get('svgDependencies')
    const id = c.get('newId')()
    const pictureKey = runInputKey(GAME, id, 'picture')
    await dependencies.putInput(
      pictureKey,
      picture.bytes,
      PictureFormat.contentTypeOf(picture.format),
    )
    const svg: StoredPlaygroundSvg = {
      id,
      uid: c.get('uid'),
      modelId: model.id,
      temperature: temperature.value,
      status: 'pending',
      error: null,
      pictureKey,
      assetKey: null,
      createdAt: c.get('now')(),
      settledAt: null,
    }
    const repository = c.get('svgRepository')
    await repository.add(svg)
    try {
      await dependencies.enqueue({
        jobId: id,
        gameId: GAME,
        model: model.id,
        prompt: '',
        task: {
          kind: 'svg',
          imageUrl: runInputUrl(dependencies.origin, id, 'picture'),
          temperature: temperature.value,
          ext: SVG_EXTENSION,
        },
      })
    } catch (error) {
      const reason = messageOf(error)
      const settledAt = c.get('now')()
      await repository.follow(id, 'pending', {
        status: 'failed',
        error: reason,
        assetKey: null,
        settledAt,
      })
      telemetry.degraded('playground', 'svg not queued', {
        svgId: id,
        modelId: model.id,
        error: reason,
      })
      return c.json({ svg: svgViewOf({ ...svg, status: 'failed', error: reason, settledAt }) }, 502)
    }
    telemetry.trace('playground', 'svg queued', {
      svgId: id,
      modelId: model.id,
      temperature: temperature.value,
      format: picture.format,
    })
    return c.json({ svg: svgViewOf(svg) }, 201)
  })

  // One run, settled when its job ended.
  .get('/svgs/:id', async (c) => {
    const stored = await c.get('svgRepository').get(c.get('uid'), c.req.param('id'))
    if (!stored) return c.json({ error: 'not found' }, 404)
    return c.json({ svg: svgViewOf(await settled(c, stored)) })
  })

  // A run's drawing, for its owner.
  .get('/svgs/:id/drawing', async (c) => {
    const id = c.req.param('id')
    const stored = await c.get('svgRepository').get(c.get('uid'), id)
    const svg = stored ? await settled(c, stored) : null
    if (!svg?.assetKey) return c.json({ error: 'not found' }, 404)
    const object = await readLatestAsset(c.env.STUDIO_ASSETS, svg.assetKey)
    if (!object) {
      telemetry.incident('playground', 'svg drawing missing from storage', { svgId: id })
      return c.json({ error: 'the drawing is missing from storage' }, 404)
    }
    return new Response(object.body, {
      headers: { ...DRAWING_HEADERS, 'Content-Disposition': `attachment; filename="${id}.svg"` },
    })
  })
