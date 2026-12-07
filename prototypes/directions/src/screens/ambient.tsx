import { Check, ChevronRight, Download, Send, SlidersHorizontal, Star, Undo2, Upload, X } from 'lucide-react'

import { assets, modes, people, reviewQueues } from '../data'
import { href, type ScreenId, useOption } from '../options'
import { Art, Button, SectionHeading } from '../parts'
import { MachineSentences, NeedsYou, TeamNow } from './shared'
import { WorkTile } from './stage'

export const roomArtFor = (screen: ScreenId): string | null => {
  if (screen === 'home') return 'misty-harbour'
  if (screen === 'make') return 'peacock'
  if (screen === 'library') return 'fox'
  if (screen === 'review') return 'clockmaker'
  return null
}

const harbour = assets.find((asset) => asset.art === 'misty-harbour')
const peacock = assets.find((asset) => asset.art === 'peacock')
const clockmaker = assets.find((asset) => asset.art === 'clockmaker')

const Versions = ({ art, current, total, label }: { art: string; current: number; total: number; label: string }) => (
  <ol className="amb-versions" aria-label={label}>
    {Array.from({ length: total }, (_, index) => index + 1).map((version) => (
      <li key={version}>
        <a className="amb-version" href="#make" aria-current={version === current ? 'true' : undefined} aria-label={`Version ${version}`}>
          <Art name={art} alt="" className={`art version-${((version - 1) % 4) + 1}`} />
        </a>
      </li>
    ))}
  </ol>
)

const Composer = ({ placeholder, action, model }: { placeholder: string; action: string; model: string }) => (
  <form className="amb-composer" onSubmit={(event) => event.preventDefault()}>
    <label className="visually-hidden" htmlFor="amb-prompt">
      Prompt
    </label>
    <textarea id="amb-prompt" rows={1} placeholder={placeholder} />
    <div className="amb-composer-bar">
      <button type="button" className="amb-chip">
        <Upload className="inline-icon" aria-hidden="true" />
        <span>Picture</span>
      </button>
      <button type="button" className="amb-chip">
        <SlidersHorizontal className="inline-icon" aria-hidden="true" />
        <span>{model}</span>
      </button>
      <button type="submit" className="button button-primary amb-go">
        <span>{action}</span>
        <span className="button-meta">free · ~20 s</span>
      </button>
    </div>
  </form>
)

export const AmbientHome = () => {
  const option = useOption()
  if (!harbour) return null
  return (
    <div className="amb-home">
      <section className="amb-work" aria-labelledby="amb-title">
        <a className="amb-picture" href={href(option, 'make')} aria-label="Open in Make">
          <Art name={harbour.art} alt="" />
        </a>
        <div className="amb-work-body">
          <h2 className="amb-title" id="amb-title">
            {harbour.title}
          </h2>
          <p className="amb-meta">
            Version 3 of 5 · {harbour.model} on {harbour.machine} · {people[harbour.who].name}, yesterday
          </p>
          <Versions art={harbour.art} current={3} total={5} label="Versions" />
          <Composer placeholder="Say what to change, or describe something new" action="Make version 6" model="Qwen-Image 2512" />
        </div>
      </section>
      <aside className="amb-side" aria-label="What needs you">
        <SectionHeading id="h-needs">Needs you</SectionHeading>
        <NeedsYou />
      </aside>
      <div className="amb-below">
        <section aria-labelledby="h-team">
          <SectionHeading id="h-team">Team now</SectionHeading>
          <TeamNow />
        </section>
        <section aria-labelledby="h-machines">
          <SectionHeading id="h-machines" action={<a className="text-link" href={href(option, 'machines')}>All machines</a>}>
            Machines
          </SectionHeading>
          <MachineSentences />
        </section>
      </div>
      <section className="amb-recent" aria-labelledby="h-recent">
        <SectionHeading id="h-recent" action={<a className="text-link" href={href(option, 'library')}>Library</a>}>
          New from the team
        </SectionHeading>
        <ul className="recent">
          {assets.slice(1, 7).map((asset) => (
            <li key={asset.id}>
              <WorkTile asset={asset} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

export const AmbientMake = () => {
  if (!peacock) return null
  const available = modes.filter((mode) => mode.available)
  return (
    <div className="amb-make">
      <div className="amb-make-top">
        <div className="segmented" role="tablist" aria-label="What to make">
          {available.map((mode) => (
            <button key={mode.mode} type="button" role="tab" className="segment" aria-selected={mode.mode === 'Image'}>
              {mode.mode}
            </button>
          ))}
        </div>
        <a className="text-link mode-more" href="#settings">
          Music and 3D need setup
        </a>
      </div>
      <div className="amb-make-body">
        <Versions art={peacock.art} current={4} total={4} label="Versions of this picture" />
        <figure className="amb-stage">
          <Art name={peacock.art} alt="Peacock sticker with its tail fanned, version 4" className="amb-stage-art" />
          <figcaption className="amb-stage-bar">
            <span className="amb-stage-title">
              <strong>{peacock.title}</strong>
              <span className="muted">
                Version 4 · {peacock.model} on {peacock.machine} · 7 s · $0.03
              </span>
            </span>
            <span className="amb-stage-actions">
              <Button variant="quiet" icon={Star}>
                <span className="visually-hidden">Favourite</span>
              </Button>
              <Button variant="quiet" icon={Download}>
                <span className="visually-hidden">Download</span>
              </Button>
              <Button icon={Send}>Send to review</Button>
            </span>
          </figcaption>
        </figure>
      </div>
      <Composer placeholder="Peacock, sticker style: bold flat colours, thick white outline, tail fanned wide" action="Make version 5" model="FLUX.2 klein 4B" />
    </div>
  )
}

export const AmbientReview = () => {
  if (!clockmaker) return null
  return (
    <div className="amb-review">
      <div className="amb-review-top">
        <nav className="amb-queues" aria-label="Review queues">
          {reviewQueues.map((queue, index) => (
            <a key={queue.id} className="amb-queue" href="#review" aria-current={index === 0 ? 'page' : undefined}>
              {queue.name} <span className="amb-queue-count">{queue.waiting}</span>
            </a>
          ))}
        </nav>
        <p className="amb-progress-words">3 of 12</p>
      </div>
      <div className="progress amb-progress" role="progressbar" aria-valuemin={0} aria-valuemax={12} aria-valuenow={2} aria-label="Reviewed">
        <span style={{ width: `${(2 / 12) * 100}%` }} />
      </div>
      <figure className="amb-review-stage">
        <Art name={clockmaker.art} alt={clockmaker.title} className="amb-stage-art" />
        <figcaption className="amb-review-caption">
          <strong>{clockmaker.title}</strong>
          <span className="muted">
            Webber via minis-cli · {clockmaker.model} on {clockmaker.machine} · part of Workshops
          </span>
        </figcaption>
      </figure>
      <div className="amb-verdicts" role="group" aria-label="Verdict">
        <button type="button" className="button amb-verdict" data-verdict="reject">
          <X className="button-icon" aria-hidden="true" />
          <span>Reject</span>
          <kbd>R</kbd>
        </button>
        <button type="button" className="button button-quiet amb-verdict">
          <span>Skip</span>
          <ChevronRight className="button-icon" aria-hidden="true" />
          <kbd>→</kbd>
        </button>
        <button type="button" className="button button-primary amb-verdict" data-verdict="accept">
          <Check className="button-icon" aria-hidden="true" />
          <span>Accept</span>
          <kbd>A</kbd>
        </button>
      </div>
      <p className="amb-last" role="status">
        You accepted picture 2.{' '}
        <button type="button" className="text-button">
          <Undo2 className="inline-icon" aria-hidden="true" /> Undo <kbd>U</kbd>
        </button>
      </p>
    </div>
  )
}
