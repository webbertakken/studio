// The room takes its colour from the work: sample the picture, find its dominant hue in OKLCH,
// and hand the shell a hue and a chroma; lightness stays fixed in CSS so contrast never moves.
import { useEffect } from 'react'

type Room = { readonly hue: number; readonly chroma: number }

const cache = new Map<string, Room>()

const toLinear = (channel: number) => {
  const scaled = channel / 255
  return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
}

const toOklch = (red: number, green: number, blue: number) => {
  const r = toLinear(red)
  const g = toLinear(green)
  const b = toLinear(blue)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bAxis = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const chroma = Math.hypot(a, bAxis)
  const hue = ((Math.atan2(bAxis, a) * 180) / Math.PI + 360) % 360
  return { lightness, chroma, hue }
}

const hueBins = 24

export const sampleRoom = async (art: string): Promise<Room> => {
  const cached = cache.get(art)
  if (cached) return cached
  const image = new Image()
  image.src = `/work/${art}.webp`
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 48
  canvas.height = 48
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return { hue: 250, chroma: 0.04 }
  context.drawImage(image, 0, 0, 48, 48)
  const pixels = context.getImageData(0, 0, 48, 48).data
  const weights = new Array<number>(hueBins).fill(0)
  const counts = new Array<number>(hueBins).fill(0)
  for (let index = 0; index < pixels.length; index += 4) {
    const colour = toOklch(pixels[index] ?? 0, pixels[index + 1] ?? 0, pixels[index + 2] ?? 0)
    if (colour.lightness < 0.18 || colour.lightness > 0.94 || colour.chroma < 0.025) continue
    const bin = Math.floor(colour.hue / (360 / hueBins)) % hueBins
    weights[bin] = (weights[bin] ?? 0) + colour.chroma
    counts[bin] = (counts[bin] ?? 0) + 1
  }
  const best = weights.reduce((bestIndex, weight, index, all) => (weight > (all[bestIndex] ?? 0) ? index : bestIndex), 0)
  const averageChroma = counts[best] ? (weights[best] ?? 0) / (counts[best] ?? 1) : 0
  const room = {
    hue: Math.round(best * (360 / hueBins) + 360 / hueBins / 2),
    chroma: counts[best] ? Math.min(0.12, Math.max(0.035, averageChroma)) : 0.02,
  }
  cache.set(art, room)
  return room
}

export const useRoom = (art: string | null) => {
  useEffect(() => {
    const root = document.documentElement
    if (!art) {
      root.style.removeProperty('--room-h')
      root.style.removeProperty('--room-c')
      root.style.removeProperty('--room-art')
      return
    }
    let cancelled = false
    void sampleRoom(art).then((room) => {
      if (cancelled) return
      root.style.setProperty('--room-h', String(room.hue))
      root.style.setProperty('--room-c', room.chroma.toFixed(3))
      root.style.setProperty('--room-art', `url("/work/${art}.webp")`)
      root.dataset.roomReady = art
    })
    return () => {
      cancelled = true
    }
  }, [art])
}
