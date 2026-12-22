import { describe, expect, it } from 'vitest'
import {
  framedView,
  keyAction,
  KEY_TURN_RAD,
  KEY_ZOOM,
  LIGHTINGS,
  orbited,
  pictureView,
  viewAfter,
  ZOOM_LIMITS,
  type View,
} from './meshView'

const distance = (view: View) =>
  Math.hypot(
    view.position.x - view.target.x,
    view.position.y - view.target.y,
    view.position.z - view.target.z,
  )

const ORIGIN = { x: 0, y: 0, z: 0 }

describe('the 3D viewer', () => {
  it('frames a model whole, from the front and a little above', () => {
    const view = framedView({ x: 1, y: 2, z: 3 }, 0.5)
    expect(view.target).toEqual({ x: 1, y: 2, z: 3 })
    expect(view.position.z).toBeGreaterThan(3)
    expect(view.position.y).toBeGreaterThan(2)
    // Further away for a bigger model, in proportion.
    expect(distance(framedView(ORIGIN, 2))).toBeCloseTo(4 * distance(framedView(ORIGIN, 0.5)))
    // An empty model still gets a view.
    expect(distance(framedView(ORIGIN, 0))).toBeGreaterThan(0)
  })

  it('is drawn from the same side, nearer, and still whole', () => {
    const framed = framedView({ x: 1, y: 2, z: 3 }, 0.5)
    const view = pictureView(framed)
    expect(view.target).toEqual(framed.target)
    expect(distance(view)).toBeCloseTo(0.8 * distance(framed))
    // The sphere around the model still fits the field of view.
    expect(distance(view) * Math.sin(((35 / 2) * Math.PI) / 180)).toBeGreaterThan(0.5)
  })

  it('turns around the target at the same distance, and never over a pole', () => {
    const framed = framedView(ORIGIN, 1)
    const turned = orbited(framed, KEY_TURN_RAD, 0)
    expect(distance(turned)).toBeCloseTo(distance(framed))
    expect(turned.position.y).toBeCloseTo(framed.position.y)
    let up = framed
    for (let i = 0; i < 40; i += 1) up = orbited(up, 0, -KEY_TURN_RAD)
    expect(up.position.y).toBeLessThan(distance(framed))
    expect(Math.hypot(up.position.x, up.position.z)).toBeGreaterThan(0)
  })

  it('maps the keys to their moves and leaves every other key alone', () => {
    expect(
      ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', '_', '0', 'a'].map(
        keyAction,
      ),
    ).toEqual(['left', 'right', 'up', 'down', 'in', 'in', 'out', 'out', 'reset', null])
  })

  it('zooms by a fixed step within its limits, and resets to the framed view', () => {
    const framed = framedView(ORIGIN, 1)
    expect(distance(viewAfter('in', framed, framed))).toBeCloseTo(distance(framed) / KEY_ZOOM)
    let near = framed
    for (let i = 0; i < 30; i += 1) near = viewAfter('in', near, framed)
    expect(distance(near)).toBeCloseTo(distance(framed) * ZOOM_LIMITS.near)
    let far = framed
    for (let i = 0; i < 30; i += 1) far = viewAfter('out', far, framed)
    expect(distance(far)).toBeCloseTo(distance(framed) * ZOOM_LIMITS.far)
    expect(viewAfter('reset', far, framed)).toBe(framed)
    expect(viewAfter('left', framed, framed)).not.toEqual(framed)
    expect(viewAfter('down', framed, framed).position.y).toBeLessThan(framed.position.y)
  })

  it('offers Studio, Soft and Rim lighting, Studio first', () => {
    expect(LIGHTINGS.map((lighting) => lighting.label)).toEqual(['Studio', 'Soft', 'Rim'])
    for (const lighting of LIGHTINGS) expect(lighting.lights.length).toBeGreaterThan(0)
  })
})
