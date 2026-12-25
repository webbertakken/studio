// Home (information-architecture.md, Home): the maker's latest work as the title of the page, with
// its versions and the composer that continues it; Needs you beside it, one action per row; then
// Team now and Machines; New from the team closes the page as picture tiles.
import { Link } from '@tanstack/react-router'
import { SectionHeading, StateWord } from '../../design/controls'
import { useRoom } from '../../design/useRoom'
import { runStateOf } from '../../modules/generation/client/jobsView'
import { runTitleOf } from '../../modules/generation/client/jobTitle'
import { machinesSentence } from '../../modules/generation/client/Machines'
import { spentShare } from '../../modules/hosted/client/KeysAndCaps'
import {
  Face,
  KindMark,
  madeByOf,
  titleOf as assetTitleOf,
} from '../../modules/library/client/assets'
import type { PlaygroundApi } from '../../modules/make/client/playgroundApi'
import { titleOf, versionInFocus, versionNumberOf, worksOf } from '../../modules/make/client/thread'
import { Versions, WorkComposer } from '../../modules/make/client/Work'
import type { AgentLoginView } from '../../shared/agentAccess/wire'
import type { HostedProviderView } from '../../shared/hosted/views'
import type { LibraryItem } from '../../shared/library'
import { projectName } from '../../shared/projectNames'
import type { Me } from '../../shared/team'
import type { ModelRole } from '../../shared/types/modelRoles'
import type { PlaygroundImage } from '../../shared/types/playground'
import type { GlobalJobView, PendingWorkerView, WorkerView } from '../../shared/types/worker'
import { ago } from '../time'

/** A provider this close to its cap is named in Needs you. */
export const NEAR_CAP_SHARE = 0.9

/** New from the team shows this many works. */
export const NEW_FROM_TEAM_MAX = 8

export type HomeData = {
  readonly images: ReadonlyArray<PlaygroundImage>
  readonly defaults: Readonly<Record<ModelRole, string | null>>
  readonly jobs: ReadonlyArray<GlobalJobView>
  /** The newest work of everyone on the team, a run of the same thing once. */
  readonly team: ReadonlyArray<LibraryItem>
  readonly machines: ReadonlyArray<WorkerView>
  readonly joins: ReadonlyArray<PendingWorkerView>
  readonly logins: ReadonlyArray<AgentLoginView>
  readonly providers: ReadonlyArray<HostedProviderView>
}

type HomeProps = HomeData & {
  readonly me: Me
  readonly api: PlaygroundApi
  readonly onStarted: (image: PlaygroundImage) => Promise<void>
  readonly now: Date
}

type Need = {
  readonly id: string
  readonly words: string
  readonly action: string
  readonly to: string
}

/** Needs you, in order (information-architecture.md, Home): failed, landed, approvals, caps. */
export const needsOf = (
  data: Pick<HomeData, 'images' | 'joins' | 'logins' | 'providers'>,
  owner: boolean,
): ReadonlyArray<Need> => {
  const failed = data.images.filter((image) => image.status === 'failed').slice(-3)
  return [
    ...failed.map((image) => ({
      id: `failed-${image.id}`,
      words: `Your picture “${image.prompt ?? 'upload'}” failed: ${image.error ?? 'no reason given'}`,
      action: 'Open',
      to: `/make?v=${image.id}`,
    })),
    ...(owner && data.joins.length > 0
      ? [
          {
            id: 'joins',
            words: `${data.joins.length} ${data.joins.length === 1 ? 'machine asks' : 'machines ask'} to join`,
            action: 'Review',
            to: '/machines',
          },
        ]
      : []),
    ...(data.logins.length > 0
      ? [
          {
            id: 'logins',
            words: `${data.logins.length} ${data.logins.length === 1 ? 'agent waits' : 'agents wait'} to sign in`,
            action: 'Review',
            to: '/agents',
          },
        ]
      : []),
    ...data.providers
      .filter((provider) => provider.configured && spentShare(provider) >= NEAR_CAP_SHARE)
      .map((provider) => ({
        id: `cap-${provider.provider}`,
        words: `${provider.label} is near its monthly cap`,
        action: owner ? 'Raise' : 'See',
        to: '/settings/keys',
      })),
  ]
}

const Needs = ({ needs }: { needs: ReadonlyArray<Need> }) =>
  needs.length === 0 ? (
    <p className="empty-line">Nothing needs you.</p>
  ) : (
    <ul className="rows">
      {needs.map((need) => (
        <li key={need.id}>
          <span className="row-text">{need.words}</span>
          <Link className="pill" data-variant="secondary" to={need.to}>
            {need.action}
          </Link>
        </li>
      ))}
    </ul>
  )

const TeamNow = ({ jobs }: { jobs: ReadonlyArray<GlobalJobView> }) => {
  const running = jobs.filter((job) => runStateOf(job.status) === 'running')
  const waiting = jobs.filter((job) => runStateOf(job.status) === 'waiting')
  if (running.length + waiting.length === 0)
    return <p className="empty-line">Nothing is running. A new picture starts at once.</p>
  return (
    <ul className="rows">
      {[...running, ...waiting].slice(0, 5).map((job) => (
        <li key={job.id}>
          <StateWord state={runStateOf(job.status)} />
          <span className="row-text">
            <span className="job-title">{runTitleOf(job)}</span>
            <span className="quiet type-label">{projectName(job.gameId)}</span>
          </span>
        </li>
      ))}
      {running.length + waiting.length > 5 ? (
        <li>
          <Link className="text-link" to="/jobs">
            {running.length} running · {waiting.length} waiting
          </Link>
        </li>
      ) : null}
    </ul>
  )
}

export const Home = ({
  me,
  images,
  defaults,
  jobs,
  machines,
  joins,
  logins,
  providers,
  team,
  api,
  onStarted,
  now,
}: HomeProps) => {
  const work = worksOf(images)[0]
  const focus = work ? versionInFocus(work) : undefined
  const shown = work?.versions.findLast((image) => image.status === 'done' && image.picturePath)
  useRoom(shown?.picturePath ?? null)
  return (
    <div className="home">
      <section className="home-work" aria-labelledby="home-title">
        {work && shown?.picturePath ? (
          <Link
            className="home-picture"
            to="/make"
            search={{ v: shown.id }}
            aria-label="Open in Make"
          >
            <img src={shown.picturePath} alt="" />
          </Link>
        ) : null}
        <div className="home-work-body">
          <h2 className="home-title" id="home-title">
            {work ? titleOf(work) : 'Make your first picture'}
          </h2>
          {work && focus ? (
            <>
              <p className="quiet tabular">
                Version {versionNumberOf(work, focus.id)} of {work.versions.length}
                {focus.modelId ? ` · ${focus.modelId}` : ''} · {ago(focus.createdAt, now)}
              </p>
              {work.versions.length > 1 ? <Versions work={work} current={focus.id} linked /> : null}
            </>
          ) : null}
          <WorkComposer
            work={work}
            focus={focus}
            defaults={defaults}
            api={api}
            onStarted={onStarted}
            now={now}
          />
        </div>
      </section>
      <aside className="home-side" aria-labelledby="home-needs">
        <SectionHeading id="home-needs">Needs you</SectionHeading>
        <Needs needs={needsOf({ images, joins, logins, providers }, me.role === 'owner')} />
      </aside>
      <div className="home-below">
        <section aria-labelledby="home-team">
          <SectionHeading
            id="home-team"
            action={
              <Link className="text-link" to="/jobs">
                Jobs
              </Link>
            }
          >
            Team now
          </SectionHeading>
          <TeamNow jobs={jobs} />
        </section>
        <section aria-labelledby="home-machines">
          <SectionHeading
            id="home-machines"
            action={
              <Link className="text-link" to="/machines">
                All machines
              </Link>
            }
          >
            Machines
          </SectionHeading>
          <p>{machinesSentence(machines)}</p>
        </section>
      </div>
      {team.length > 0 ? (
        <section className="home-recent" aria-labelledby="home-recent">
          <SectionHeading
            id="home-recent"
            action={
              <Link className="text-link" to="/explore">
                Explore
              </Link>
            }
          >
            New from the team
          </SectionHeading>
          <ul className="tiles">
            {team.map((made) => (
              <li key={made.id}>
                <Link className="tile" to="/explore" search={{ item: made.id }} preload={false}>
                  <Face item={made} />
                  <span className="tile-words">
                    <span>{assetTitleOf(made)}</span>
                    <span className="quiet type-label">{madeByOf(made, me.id)}</span>
                  </span>
                  <KindMark kind={made.kind} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
