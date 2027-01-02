// Rules: audition.md, Sounds: the moment itself, and what is said of one that has no picture yet.
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Moment } from '../../../shared/audition/cueSheet'
import { readSheet } from '../../../shared/audition/harbourLights.fixture'
import { MomentPicture } from './MomentPicture'

type Props = Parameters<typeof MomentPicture>[0]

const momentOf = (id: string): Moment => {
  const moment = readSheet().moments.find((one) => one.id === id)
  if (moment === undefined) throw new Error(`no moment ${id}`)
  return moment
}
const docks = momentOf('boat.docks')
const lamp = momentOf('lamp.lit')

/** The name of the picture, which is the button that plays all that the moment has. */
const nameOf = (props: Partial<Props>) => {
  const { unmount } = render(
    <MomentPicture
      moment={docks}
      round={[]}
      view="near"
      onView={() => undefined}
      urlOf={(path) => `/files/${path}`}
      sounding={null}
      onPress={() => undefined}
      {...props}
    />,
  )
  const [picture] = screen.getAllByRole('button')
  const name = picture?.getAttribute('aria-label')
  unmount()
  return name
}

describe('the name of the picture of a moment', () => {
  it('is what the picture shows', () => {
    expect(nameOf({})).toBe('A small ferry against a wooden quay')
  })

  it('says that there is none yet, and when the moment is, as the screen does', () => {
    const none = 'A lamp is lit, no picture yet: The player lights a lamp on the pier'
    expect(nameOf({ moment: lamp })).toBe(none)
  })

  it('describes no picture that the game names and has not sent', () => {
    const none = 'A boat docks, no picture yet: A ferry touches the quay and its rope is thrown'
    expect(nameOf({ urlOf: () => null })).toBe(none)
  })

  it('is the moment where only the film of its round shows it', () => {
    const round = [{ film: 'round.mp4', at: 3, where: { x: 0.5, y: 0.5 } }]
    expect(nameOf({ moment: lamp, round, view: 'round' })).toBe('A lamp is lit')
  })
})
