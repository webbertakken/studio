import type { Page } from '@playwright/test'
// The invented benchmark of picture models, with pictures that a browser draws: a quay with a gull and a lantern, and what
// three models that do not exist made of it.
import { createHash } from 'node:crypto'
import { harbourPictures } from '../src/shared/pictureBenchmark/pictureBenchmark.fixture'

const API = '/api/v1/generation/picture-benchmark'

type Scene = { readonly gull: boolean; readonly lantern: boolean; readonly tint: number }

const SCENES = {
  original: { gull: true, lantern: true, tint: 0 },
  raw: { gull: false, lantern: false, tint: 0.16 },
  composite: { gull: false, lantern: true, tint: 0 },
  matched: { gull: false, lantern: false, tint: 0.04 },
} as const satisfies Record<string, Scene>

/** Drawn in the page, as a browser writes WebP. */
const drawn = (page: Page, scene: Scene): Promise<string> =>
  page.evaluate(({ gull, lantern, tint }) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1184
    canvas.height = 880
    const pen = canvas.getContext('2d')
    if (pen === null) throw new Error('no canvas')
    const fill = (colour: string, ...at: [number, number, number, number]) => {
      pen.fillStyle = colour
      pen.fillRect(...at)
    }
    const sky = pen.createLinearGradient(0, 0, 0, 500)
    sky.addColorStop(0, '#26435c')
    sky.addColorStop(1, '#d9a679')
    pen.fillStyle = sky
    pen.fillRect(0, 0, 1184, 520)
    fill('#1f4a5c', 0, 500, 1184, 380)
    for (let wave = 0; wave < 60; wave += 1)
      fill('#3a6f80', (wave * 197) % 1184, 520 + ((wave * 53) % 200), 70, 4)
    fill('#54402f', 0, 690, 1184, 190)
    for (let plank = 0; plank < 1184; plank += 74) fill('#3f2f22', plank, 690, 5, 190)
    fill('#73553d', 640, 200, 440, 500)
    for (let board = 640; board < 1080; board += 44) fill('#5d4431', board, 200, 4, 500)
    fill('#2c3f38', 860, 420, 150, 280)
    fill('#33291f', 240, 400, 70, 300)
    if (gull) {
      pen.fillStyle = '#eef0ee'
      pen.beginPath()
      pen.ellipse(275, 340, 95, 48, -0.2, 0, 7)
      pen.ellipse(350, 290, 34, 30, 0, 0, 7)
      pen.fill()
      fill('#e0912c', 378, 288, 34, 10)
    }
    if (lantern) {
      fill('#ffd983', 745, 330, 62, 96)
      fill('#1d1a17', 735, 316, 82, 16)
      fill('#1d1a17', 735, 424, 82, 12)
    }
    fill(`rgb(180 60 20 / ${tint})`, 0, 0, 1184, 880)
    return canvas.toDataURL('image/webp', 0.8).split(',')[1] ?? ''
  }, scene)

/** Brings the whole of it in, as an agent of the owner does. `page` is signed in as the owner. */
export const bringHarbourPictures = async (page: Page): Promise<void> => {
  const nameOf = async (scene: Scene): Promise<string> => {
    const data = Buffer.from(await drawn(page, scene), 'base64')
    const file = `${createHash('sha256').update(data).digest('hex')}.webp`
    const put = await page.request.put(`${API}/pictures/${file}`, { data })
    if (!put.ok()) throw new Error(await put.text())
    return file
  }
  const push = harbourPictures({
    original: await nameOf(SCENES.original),
    raw: await nameOf(SCENES.raw),
    composite: await nameOf(SCENES.composite),
    matched: await nameOf(SCENES.matched),
  })
  const pushed = await page.request.put(API, { data: push })
  if (!pushed.ok()) throw new Error(await pushed.text())
}
