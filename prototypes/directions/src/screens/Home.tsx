import { Upload } from 'lucide-react'

import { assets, reviewWaitingTotal, threads } from '../data'
import { href, isStage, useOption } from '../options'
import { Art, Button, SectionHeading, WallLabel } from '../parts'
import { StageHome } from './stage'
import { BookingSheet, Continue, MachineSentences, NeedsYou, rankedRuns, RunsBoard, TeamNow } from './shared'
import { AmbientHome } from './ambient'

const QuickMake = () => (
  <form className="quick-make" onSubmit={(event) => event.preventDefault()}>
    <label className="visually-hidden" htmlFor="quick-prompt">
      Describe a picture
    </label>
    <input id="quick-prompt" className="quick-input" placeholder="Describe a picture, or drop one here" />
    <Button icon={Upload} variant="quiet">
      Upload
    </Button>
    <button type="submit" className="button button-primary">
      <span>Make</span>
      <span className="button-meta">free · ~20 s</span>
    </button>
  </form>
)

const RegistrarHome = () => (
  <div className="home home-registrar">
    <section className="home-main" aria-labelledby="h-needs">
      <SectionHeading id="h-needs">Needs you</SectionHeading>
      <NeedsYou />
      <SectionHeading id="h-continue">Continue where you left off</SectionHeading>
      <ul className="exhibits" aria-labelledby="h-continue">
        {threads.map((thread) => {
          const asset = assets.find((candidate) => candidate.art === thread.art)
          return asset ? (
            <li key={thread.id}>
              <a className="exhibit" href={href('a', 'make')}>
                <Art name={thread.art} alt="" />
                <WallLabel asset={asset} />
              </a>
            </li>
          ) : null
        })}
      </ul>
    </section>
    <aside className="home-side" aria-label="Team">
      <SectionHeading>Team now</SectionHeading>
      <TeamNow />
      <SectionHeading>Machines</SectionHeading>
      <MachineSentences />
    </aside>
  </div>
)

const PrintRoomHome = () => (
  <div className="home home-print">
    <QuickMake />
    <section aria-labelledby="h-sheet">
      <SectionHeading id="h-sheet" action={<a className="text-link" href={href('b', 'machines')}>All machines</a>}>
        Machines today
      </SectionHeading>
      <BookingSheet />
    </section>
    <div className="home-columns">
      <section aria-labelledby="h-needs">
        <SectionHeading id="h-needs">Needs you</SectionHeading>
        <NeedsYou compact />
        </section>
      <section aria-labelledby="h-continue">
        <SectionHeading id="h-continue">Continue</SectionHeading>
        <Continue />
      </section>
    </div>
  </div>
)

const DeparturesHome = () => (
  <div className="home home-departures">
    <ul className="tally" aria-label="Waiting for you">
      <li>
        <a href={href('c', 'review')}>
          <span className="tally-number">{reviewWaitingTotal}</span>
          <span className="tally-label">to review</span>
        </a>
      </li>
      <li data-tone="danger">
        <a href={href('c', 'jobs')}>
          <span className="tally-number">1</span>
          <span className="tally-label">failed run</span>
        </a>
      </li>
      <li>
        <a href={href('c', 'settings')}>
          <span className="tally-number">2</span>
          <span className="tally-label">approvals</span>
        </a>
      </li>
      <li>
        <a href={href('c', 'machines')}>
          <span className="tally-number">2/4</span>
          <span className="tally-label">machines ready</span>
        </a>
      </li>
    </ul>
    <section aria-labelledby="h-board">
      <SectionHeading id="h-board" action={<a className="text-link" href={href('c', 'jobs')}>All jobs</a>}>
        Runs
      </SectionHeading>
      <RunsBoard rows={rankedRuns()} caption="Runs, your changes first" />
    </section>
    <div className="home-columns">
      <section aria-labelledby="h-continue">
        <SectionHeading id="h-continue">Continue</SectionHeading>
        <Continue />
      </section>
      <section aria-labelledby="h-machines">
        <SectionHeading id="h-machines">Machines</SectionHeading>
        <MachineSentences />
      </section>
    </div>
  </div>
)

const StandardHome = () => (
  <div className="home home-standard">
    <p className="greeting">Good afternoon, Webber. Five things need you.</p>
    <QuickMake />
    <div className="home-columns home-columns-wide">
      <section className="card" aria-labelledby="h-needs">
        <SectionHeading id="h-needs">Needs you</SectionHeading>
        <NeedsYou compact />
      </section>
      <section className="card" aria-labelledby="h-team">
        <SectionHeading id="h-team">Team now</SectionHeading>
        <TeamNow />
      </section>
    </div>
    <section aria-labelledby="h-continue">
      <SectionHeading id="h-continue">Continue</SectionHeading>
      <Continue />
    </section>
  </div>
)

export const Home = () => {
  const option = useOption()
  if (option === 'f') return <AmbientHome />
  if (isStage(option)) return <StageHome />
  if (option === 'a') return <RegistrarHome />
  if (option === 'b') return <PrintRoomHome />
  if (option === 'c') return <DeparturesHome />
  return <StandardHome />
}
