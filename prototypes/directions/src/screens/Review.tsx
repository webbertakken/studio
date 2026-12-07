import { Check, ChevronRight, Undo2, X } from 'lucide-react'

import { assets, reviewQueues } from '../data'
import { useOption } from '../options'
import { Art, PersonName, WallLabel } from '../parts'
import { AmbientReview } from './ambient'

const item = assets.find((asset) => asset.art === 'clockmaker')

export const Review = () => {
  const option = useOption()
  if (option === 'f') return <AmbientReview />
  if (!item) return null
  return (
    <div className="review">
      <nav className="queues" aria-label="Review queues">
        {reviewQueues.map((queue, index) => (
          <a key={queue.id} className="queue" href="#review" aria-current={index === 0 ? 'page' : undefined}>
            <span className="queue-name">{queue.name}</span>
            <span className="queue-count">{queue.waiting}</span>
          </a>
        ))}
      </nav>
      <section className="review-item" aria-labelledby="review-title">
        <div className="review-progress">
          <h2 id="review-title">Pictures · 3 of 12</h2>
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={12} aria-valuenow={2} aria-label="Reviewed">
            <span style={{ width: `${(2 / 12) * 100}%` }} />
          </div>
          <p className="review-last" role="status">
            You accepted picture 2.{' '}
            <button type="button" className="text-button">
              Undo <kbd>U</kbd>
            </button>
          </p>
        </div>
        <figure className="review-stage">
          <Art name={item.art} alt={item.title} className="review-art" />
          <figcaption className="review-context">
            {option === 'a' || option === 'g' ? (
              <WallLabel asset={item} />
            ) : (
              <>
                <p className="review-name">{item.title}</p>
                <p className="muted">
                  <PersonName who={item.who} viaAgent="minis-cli" /> · {item.model} on {item.machine} · part of Workshops
                </p>
              </>
            )}
          </figcaption>
        </figure>
        <div className="verdicts" role="group" aria-label="Verdict">
          <button type="button" className="button button-verdict" data-verdict="reject">
            <X className="button-icon" aria-hidden="true" />
            <span>Reject</span>
            <kbd>R</kbd>
          </button>
          <button type="button" className="button button-quiet">
            <span>Skip</span>
            <ChevronRight className="button-icon" aria-hidden="true" />
            <kbd>→</kbd>
          </button>
          <button type="button" className="button button-verdict" data-verdict="accept">
            <Check className="button-icon" aria-hidden="true" />
            <span>Accept</span>
            <kbd>A</kbd>
          </button>
        </div>
        <p className="review-help muted">
          <Undo2 className="inline-icon" aria-hidden="true" /> Reject asks for a reason: wrong subject, artefacts, text in the picture, other.
        </p>
      </section>
    </div>
  )
}
