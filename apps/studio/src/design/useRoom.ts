// Lights the room with the work in focus (visual-language.md, "The room"): samples the picture,
// sets --room-h and --room-c on the document, and the stylesheet does the rest. With no work in
// focus the room is neutral.
import { useEffect } from 'react'
import { telemetry } from '../shared/telemetry'
import { ROOM_SAMPLE_SIZE, roomFromPixels } from './room'
import type { Room } from './roomTokens'

const rooms = new Map<string, Promise<Room>>()

const samplePicture = async (url: string): Promise<Room> => {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = ROOM_SAMPLE_SIZE
  canvas.height = ROOM_SAMPLE_SIZE
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('No 2D canvas context')
  context.drawImage(image, 0, 0, ROOM_SAMPLE_SIZE, ROOM_SAMPLE_SIZE)
  return roomFromPixels(context.getImageData(0, 0, ROOM_SAMPLE_SIZE, ROOM_SAMPLE_SIZE).data)
}

/** The room a picture lights; sampled once per URL. */
export const roomOf = (url: string): Promise<Room> => {
  const known = rooms.get(url)
  if (known) return known
  const sampled = samplePicture(url)
  rooms.set(url, sampled)
  sampled.catch(() => rooms.delete(url))
  return sampled
}

const light = (root: HTMLElement, url: string | null, room: Room | null) => {
  if (!url || !room) {
    root.style.removeProperty('--room-h')
    root.style.removeProperty('--room-c')
    root.style.removeProperty('--room-art')
    delete root.dataset['room']
    return
  }
  root.style.setProperty('--room-h', String(room.hue))
  root.style.setProperty('--room-c', room.chroma.toFixed(3))
  root.style.setProperty('--room-art', `url(${JSON.stringify(url)})`)
  root.dataset['room'] = `${room.hue} ${room.chroma.toFixed(3)}`
}

/** Lights the room with the picture at `url`, or stands in the neutral room for `null`. */
export const useRoom = (url: string | null): void => {
  useEffect(() => {
    const root = document.documentElement
    let current = true
    const relight = async () => {
      if (!url) {
        light(root, null, null)
        return
      }
      try {
        const room = await roomOf(url)
        if (current) light(root, url, room)
      } catch (error) {
        telemetry.degraded('room', 'picture could not be sampled; the room stays neutral', {
          url,
          error,
        })
        if (current) light(root, null, null)
      }
    }
    void relight()
    return () => {
      current = false
    }
  }, [url])
}
