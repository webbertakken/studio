import { ArrowUpRight } from 'lucide-react'

import { type Asset, assets, machines, people, reviewWaitingTotal } from '../data'
import { href, useOption } from '../options'
import { Art, SectionHeading, WallLabel } from '../parts'
import { MachineSentences, NeedsYou, TeamNow } from './shared'

export const GreaseMark = ({ kind }: { kind: 'circle' | 'cross' }) => (
  <svg className={`grease grease-${kind}`} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    {kind === 'circle' ? (
      <path d="M 30 14 C 58 2, 94 14, 93 46 C 92 80, 60 95, 33 89 C 8 83, 3 52, 12 32 C 18 18, 34 9, 52 11" />
    ) : (
      <>
        <path d="M 18 16 C 40 38, 62 60, 84 86" />
        <path d="M 82 14 C 62 36, 40 62, 16 84" />
      </>
    )}
  </svg>
)

const frameNumber = (asset: Asset) => `${asset.accession.slice(-2)}A`

export const WorkTile = ({ asset, selected }: { asset: Asset; selected?: boolean }) => {
  const option = useOption()
  return (
    <button type="button" className="work" aria-pressed={selected} aria-label={asset.title} aria-describedby={`work-${asset.id}`}>
      <span className="work-frame">
        <Art name={asset.art} alt="" />
        {option === 'e' && asset.status === 'Accepted' ? <GreaseMark kind="circle" /> : null}
        {option === 'e' && asset.status === 'Rejected' ? <GreaseMark kind="cross" /> : null}
        {option === 'e' ? <span className="frame-number">{frameNumber(asset)}</span> : null}
        {asset.status === 'Waiting' ? <span className="work-waiting">Waiting</span> : null}
      </span>
      <span className="work-caption" id={`work-${asset.id}`}>
        <span className="work-title">{asset.title}</span>
        <span className="work-meta">
          {people[asset.who].name} · {asset.status === 'Draft' ? asset.kind : asset.status}
        </span>
      </span>
    </button>
  )
}

const hero = assets.find((asset) => asset.art === 'misty-harbour')

const Modules = () => {
  const option = useOption()
  const ready = machines.filter((machine) => machine.state === 'ready' || machine.state === 'running').length
  return (
    <ul className="modules" aria-label="At a glance">
      <li>
        <a href={href(option, 'review')}>
          <span className="module-number">{reviewWaitingTotal}</span>
          <span className="module-label">to review</span>
        </a>
      </li>
      <li data-tone="danger">
        <a href={href(option, 'jobs')}>
          <span className="module-number">1</span>
          <span className="module-label">run failed</span>
        </a>
      </li>
      <li>
        <a href={href(option, 'settings')}>
          <span className="module-number">2</span>
          <span className="module-label">asking to join</span>
        </a>
      </li>
      <li>
        <a href={href(option, 'machines')}>
          <span className="module-number">
            {ready}
            <span className="module-of">/{machines.length}</span>
          </span>
          <span className="module-label">machines ready</span>
        </a>
      </li>
    </ul>
  )
}

export const StageHome = () => {
  const option = useOption()
  if (!hero) return null
  return (
    <div className="stage-home">
      {option === 'h' ? <Modules /> : null}
      <section className="hero" aria-labelledby="hero-title">
        <a className="hero-picture" href={href(option, 'make')} aria-label="Open in Make">
          <Art name={hero.art} alt="" />
          {option === 'e' ? <span className="frame-number">{frameNumber(hero)}</span> : null}
        </a>
        <div className="hero-body">
          {option === 'g' ? (
            <WallLabel asset={hero} full />
          ) : (
            <>
              <h2 className="hero-title" id="hero-title">
                {hero.title}
              </h2>
              <p className="hero-meta">
                Version 3 of 5 · {hero.model} on {hero.machine} · {people[hero.who].name}, yesterday
              </p>
            </>
          )}
          {option === 'g' ? (
            <h2 className="visually-hidden" id="hero-title">
              {hero.title}
            </h2>
          ) : null}
          <ol className="hero-versions" aria-label="Versions">
            {[1, 2, 3, 4].map((version) => (
              <li key={version}>
                <a className="hero-version" href={href(option, 'make')} aria-current={version === 3 ? 'true' : undefined} aria-label={`Version ${version}`}>
                  <Art name={hero.art} alt="" className={`art version-${version}`} />
                </a>
              </li>
            ))}
          </ol>
          <form className="hero-composer" onSubmit={(event) => event.preventDefault()}>
            <label className="visually-hidden" htmlFor="hero-prompt">
              What to change
            </label>
            <input id="hero-prompt" placeholder="Say what to change, or describe something new" />
            <div className="hero-composer-bar">
              <span className="hero-composer-model">Qwen-Image 2512 · Webber's desktop</span>
              <button type="submit" className="button button-primary">
                <span>Make version 6</span>
                <span className="button-meta">free · ~20 s</span>
              </button>
            </div>
          </form>
        </div>
      </section>
      <div className="stage-columns">
        <section aria-labelledby="h-needs">
          <SectionHeading id="h-needs">Needs you</SectionHeading>
          <NeedsYou />
        </section>
        <aside aria-label="Team">
          <SectionHeading id="h-team">Team now</SectionHeading>
          <TeamNow />
          <SectionHeading id="h-machines" action={<a className="text-link" href={href(option, 'machines')}>Machines <ArrowUpRight className="inline-icon" aria-hidden="true" /></a>}>
            Machines
          </SectionHeading>
          <MachineSentences />
        </aside>
      </div>
      <section aria-labelledby="h-recent">
        <SectionHeading id="h-recent" action={<a className="text-link" href={href(option, 'library')}>Library <ArrowUpRight className="inline-icon" aria-hidden="true" /></a>}>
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
