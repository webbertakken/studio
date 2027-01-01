// What stands under Make's empty composer (information-architecture.md, Make: nothing open): Pick up again, the maker's
// newest works; Needs you, one action per row, beside New from the team; and one line on what runs now.
import { Link } from '@tanstack/react-router'
import { SectionHeading } from '../../design/controls'
import { runStateOf } from '../../modules/generation/client/jobsView'
import { machinesSentence } from '../../modules/generation/client/Machines'
import { spentShare } from '../../modules/hosted/client/KeysAndCaps'
import { Face, KindMark, madeByOf, titleOf } from '../../modules/library/client/assets'
import type { MakeSearch } from '../../modules/make/client/address'
import { Faces } from '../../modules/make/client/faces'
import { type PickUp, pickUpsOf } from '../../modules/make/client/pickUps'
import { PictureFace, WorkCard } from '../../modules/make/client/WorkCard'
import type { AgentLoginView } from '../../shared/agentAccess/wire'
import type { HostedProviderView } from '../../shared/hosted/views'
import type { LibraryItem } from '../../shared/library'
import type { LibraryBurst } from '../../shared/libraryBursts'
import type { Me } from '../../shared/team'
import type { PlaygroundImage } from '../../shared/types/playground'
import type { GlobalJobView, PendingWorkerView, WorkerView } from '../../shared/types/worker'
import { ago } from '../time'

/** A provider this close to its cap is named in Needs you. */
export const NEAR_CAP_SHARE = 0.9

/** New from the team shows this many works. */
export const NEW_FROM_TEAM_MAX = 6

/** Pick up again shows this many works: one row of them, or two on a narrow screen. */
const PICK_UPS_MAX = 4

export type MakeStartData = {
  /** The maker's own newest work, a run of the same thing once. */
  readonly own: ReadonlyArray<LibraryBurst>
  /** The newest work of everyone on the team, a run of the same thing once. */
  readonly team: ReadonlyArray<LibraryItem>
  readonly jobs: ReadonlyArray<GlobalJobView>
  readonly machines: ReadonlyArray<WorkerView>
  readonly joins: ReadonlyArray<PendingWorkerView>
  readonly logins: ReadonlyArray<AgentLoginView>
  readonly providers: ReadonlyArray<HostedProviderView>
  /** How many pieces wait for a verdict, in every queue together. */
  readonly toReview: number
}

type Need = {
  readonly id: string
  readonly words: string
  readonly action: string
  readonly to: string
  readonly search?: MakeSearch
}

/** Needs you, in order (information-architecture.md, Make: nothing open): failed, reviews, approvals, caps. */
export const needsOf = (
  data: Pick<MakeStartData, 'joins' | 'logins' | 'providers' | 'toReview'> & {
    readonly images: ReadonlyArray<PlaygroundImage>
  },
  owner: boolean,
): ReadonlyArray<Need> => {
  const failed = data.images.filter((image) => image.status === 'failed').slice(-3)
  return [
    ...failed.map((image) => ({
      id: `failed-${image.id}`,
      words: `Your picture “${image.prompt ?? 'upload'}” failed: ${image.error ?? 'no reason given'}`,
      action: 'Open',
      to: '/',
      search: { v: image.id },
    })),
    ...(data.toReview > 0
      ? [
          {
            id: 'review',
            words: `${data.toReview} ${data.toReview === 1 ? 'piece waits' : 'pieces wait'} for review`,
            action: 'Review',
            to: '/review',
          },
        ]
      : []),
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
          <Link className="pill" data-variant="secondary" to={need.to} search={need.search ?? {}}>
            {need.action}
          </Link>
        </li>
      ))}
    </ul>
  )

const PickUps = ({
  works,
  faces,
  now,
}: {
  works: ReadonlyArray<PickUp>
  faces: Faces
  now: Date
}) => (
  <section aria-labelledby="start-pick-up">
    <SectionHeading
      id="start-pick-up"
      action={
        <Link className="text-link" to="/library">
          Library
        </Link>
      }
    >
      Pick up again
    </SectionHeading>
    <ul className="work-cards work-cards-large">
      {works.map((work) => (
        <li key={work.id}>
          <Link className="work-card" to="/" search={work.opens} preload={false}>
            <WorkCard
              face={
                work.kind === 'picture' ? (
                  <PictureFace picture={work.picture} faces={faces} />
                ) : (
                  <Face item={work.item} />
                )
              }
              mark={<KindMark kind={work.kind} />}
              title={work.title}
              detail={[work.detail, ago(work.at, now)].filter(Boolean).join(' · ')}
            />
          </Link>
        </li>
      ))}
    </ul>
  </section>
)

const NewFromTeam = ({ team, me }: { team: ReadonlyArray<LibraryItem>; me: Me }) => (
  <section aria-labelledby="start-team">
    <SectionHeading
      id="start-team"
      action={
        <Link className="text-link" to="/explore">
          Explore
        </Link>
      }
    >
      New from the team
    </SectionHeading>
    <ul className="tiles start-tiles">
      {team.map((made) => (
        <li key={made.id}>
          <Link className="tile" to="/explore" search={{ item: made.id }} preload={false}>
            <Face item={made} />
            <span className="tile-words">
              <span>{titleOf(made)}</span>
              <span className="quiet type-label">{madeByOf(made, me.id)}</span>
            </span>
            <KindMark kind={made.kind} />
          </Link>
        </li>
      ))}
    </ul>
  </section>
)

const runningWords = (jobs: ReadonlyArray<GlobalJobView>): string => {
  const count = (state: 'running' | 'waiting') =>
    jobs.filter((job) => runStateOf(job.status) === state).length
  const [running, waiting] = [count('running'), count('waiting')]
  return running + waiting === 0
    ? 'Nothing is running.'
    : `${running} running · ${waiting} waiting.`
}

export const MakeStart = ({
  me,
  images,
  data,
  now,
}: {
  me: Me
  images: ReadonlyArray<PlaygroundImage>
  /** Undefined until it is read. */
  data: MakeStartData | undefined
  now: Date
}) => {
  if (!data) return <div className="start" aria-busy="true" />
  const works = pickUpsOf(images, data.own, PICK_UPS_MAX)
  return (
    <div className="start">
      {works.length > 0 ? (
        <PickUps
          works={works}
          faces={Faces.of(data.own.flatMap((burst) => burst.members))}
          now={now}
        />
      ) : null}
      <div className="start-pair">
        <section aria-labelledby="start-needs">
          <SectionHeading id="start-needs">Needs you</SectionHeading>
          <Needs needs={needsOf({ images, ...data }, me.role === 'owner')} />
        </section>
        {data.team.length > 0 ? <NewFromTeam team={data.team} me={me} /> : null}
      </div>
      <p className="start-now quiet">
        {runningWords(data.jobs)} {machinesSentence(data.machines)}{' '}
        <Link className="text-link" to="/jobs">
          Jobs
        </Link>
      </p>
    </div>
  )
}
