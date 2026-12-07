import { ChevronLeft, ChevronRight, Download, Send, SlidersHorizontal, Star, Upload, Wand2 } from 'lucide-react'

import { assets, modes } from '../data'
import { useOption } from '../options'
import { Art, Button, PersonName, WallLabel } from '../parts'
import { BookingSheet } from './shared'
import { AmbientMake } from './ambient'

const asset = assets.find((candidate) => candidate.art === 'peacock')
const versionLooks = ['version-1', 'version-2', 'version-3', 'version-4']

const ModeSwitch = () => {
  const available = modes.filter((mode) => mode.available)
  const unavailable = modes.filter((mode) => !mode.available)
  return (
    <div className="mode-row">
      <div className="segmented" role="tablist" aria-label="What to make">
        {available.map((mode) => (
          <button key={mode.mode} type="button" role="tab" className="segment" aria-selected={mode.mode === 'Image'}>
            {mode.mode}
          </button>
        ))}
      </div>
      <a className="text-link mode-more" href="#settings" title={unavailable.map((mode) => mode.why).join('. ')}>
        Music and 3D need setup
      </a>
    </div>
  )
}

const Details = () => {
  const option = useOption()
  if (!asset) return null
  if (option === 'a' || option === 'g') return <WallLabel asset={asset} full />
  return (
    <dl className="details">
      <div>
        <dt>Made by</dt>
        <dd>
          <PersonName who={asset.who} />
        </dd>
      </div>
      <div>
        <dt>Model</dt>
        <dd>{asset.model}</dd>
      </div>
      <div>
        <dt>Ran on</dt>
        <dd>{asset.machine} · 7 s · $0.03</dd>
      </div>
      <div>
        <dt>Size</dt>
        <dd>{asset.size}</dd>
      </div>
    </dl>
  )
}

export const Make = () => {
  const option = useOption()
  if (option === 'f') return <AmbientMake />
  return (
    <div className="make">
      <ModeSwitch />
      <div className="make-stage">
        <figure className="canvas">
          <Art name="peacock" alt="Peacock sticker with its tail fanned, version 4" className="canvas-art" />
          <figcaption className="canvas-bar">
            <span className="version-step">
              <button type="button" className="icon-button" aria-label="Previous version">
                <ChevronLeft aria-hidden="true" />
              </button>
              <span>Version 4 of 4</span>
              <button type="button" className="icon-button" aria-label="Next version" disabled>
                <ChevronRight aria-hidden="true" />
              </button>
            </span>
            <span className="canvas-actions">
              <Button variant="quiet" icon={Star}>
                Favourite
              </Button>
              <Button variant="quiet" icon={Download}>
                Download
              </Button>
              <Button icon={Send}>Send to review</Button>
            </span>
          </figcaption>
        </figure>
        <aside className="make-side" aria-label="About this version">
          <Details />
          <ol className="filmstrip" aria-label="Versions">
            {versionLooks.map((look, index) => (
              <li key={look}>
                <button type="button" className="film" aria-current={index === 3 ? 'true' : undefined} aria-label={`Version ${index + 1}`}>
                  <Art name="peacock" alt="" className={`art ${look}`} />
                  <span className="film-number">{index + 1}</span>
                </button>
              </li>
            ))}
          </ol>
          {option === 'b' ? <BookingSheet compact /> : null}
        </aside>
      </div>
      <form className="composer" onSubmit={(event) => event.preventDefault()}>
        <label className="visually-hidden" htmlFor="prompt">
          Prompt
        </label>
        <textarea id="prompt" rows={2} defaultValue="Peacock, sticker style: bold flat colours, thick white outline, tail fanned wide, on white" />
        <div className="composer-bar">
          <Button variant="quiet" icon={Upload}>
            Start from a picture
          </Button>
          <p className="composer-model">
            <Wand2 className="inline-icon" aria-hidden="true" />
            <span>
              <strong>FLUX.2 klein 4B</strong> on Sam&rsquo;s tower, warm
            </span>
            <button type="button" className="text-button">
              <SlidersHorizontal className="inline-icon" aria-hidden="true" />
              Change
            </button>
          </p>
          <button type="submit" className="button button-primary composer-go">
            <span>Make version 5</span>
            <span className="button-meta">free · ~20 s</span>
          </button>
        </div>
      </form>
    </div>
  )
}
