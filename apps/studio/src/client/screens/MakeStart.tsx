// What stands under Make's empty composer (information-architecture.md, Make: nothing open): Pick up again, the maker's
// newest works; Needs you, one action per row, beside New from the team; and one line on what runs now.
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Pill, SectionHeading } from '../../design/controls'
import { failureWords } from '../../modules/generation/client/failureWords'
import { runStateOf } from '../../modules/generation/client/jobsView'
import { machinesSentence } from '../../modules/generation/client/Machines'
import { spentShare } from '../../modules/hosted/client/KeysAndCaps'
import { clauseOf, Face, KindMark, madeByOf, titleOf } from '../../modules/library/client/assets'
import type { MakeSearch } from '../../modules/make/client/address'
import { Faces } from '../../modules/make/client/faces'
import { type PickUp, pickUpsOf } from '../../modules/make/client/pickUps'
import {
  type Again,
  againOfPicture,
  type RunAgainApi,
  useRunAgain,
} from '../../modules/make/client/RunAgain'
import { worksOf } from '../../modules/make/client/thread'
import { PictureFace, WorkCard } from '../../modules/make/client/WorkCard'
import type { AgentLoginView } from '../../shared/agentAccess/wire'
import type { HostedProviderView } from '../../shared/hosted/views'
import type { LibraryItem } from '../../shared/library'
import type { LibraryBurst } from '../../shared/libraryBursts'
import type { Me } from '../../shared/team'
import type { PlaygroundImage, PlaygroundMesh, PlaygroundSvg } from '../../shared/types/playground'
import type { GlobalJobView, PendingWorkerView, WorkerView } from '../../shared/types/worker'
import { ago, instantOf } from '../time'

/** A provider this close to its cap is named in Needs you. */
export const NEAR_CAP_SHARE = 0.9

/** New from the team shows this many works. */
export const NEW_FROM_TEAM_MAX = 6

/** Pick up again shows this many works: one row of them, or two on a narrow screen. */
const PICK_UPS_MAX = 4

export type MakeStartData = {
  /** The maker's own newest work, a run of the same thing once. */
  readonly own: ReadonlyArray<LibraryBurst>
  /** The newest work of the others on the team, a run of the same thing once. */
  readonly team: ReadonlyArray<LibraryItem>
  readonly jobs: ReadonlyArray<GlobalJobView>
  readonly machines: ReadonlyArray<WorkerView>
  readonly joins: ReadonlyArray<PendingWorkerView>
  readonly logins: ReadonlyArray<AgentLoginView>
  readonly providers: ReadonlyArray<HostedProviderView>
  /** The maker's newest drawing and newest 3D model: one that failed asks for them. */
  readonly drawing: PlaygroundSvg | undefined
  readonly mesh: PlaygroundMesh | undefined
  /** How many pieces wait for a verdict, in every queue together. */
  readonly toReview: number
}

type Need = {
  readonly id: string
  /** One line, cut short when it runs over. */
  readonly title: string
  readonly detail?: string
  readonly action: string
  readonly to: string
  readonly search?: MakeSearch
  /** How a failed run is run again, from its row; its name then opens it. */
  readonly again?: Again
}

/** A failure asks for its maker this long. */
const FAILURE_ASKS_MS = 3 * 24 * 60 * 60 * 1000

/** What a run says when its maker stopped it: nothing they need to hear. */
const CANCELLED = /cancelled by user/i

type Run = Pick<PlaygroundImage, 'id' | 'status' | 'error' | 'createdAt'>

/** Whether a run failed in a way its maker wants to hear of: lately, and not by their own hand. */
const asksFor = ({ status, error, createdAt }: Run, now: Date): boolean =>
  status === 'failed' &&
  !CANCELLED.test(error ?? '') &&
  now.getTime() - instantOf(createdAt).getTime() < FAILURE_ASKS_MS

const failedRow = (
  { id, error }: Run,
  row: { readonly title: string; readonly opens: MakeSearch; readonly again: Again | undefined },
): Need => ({
  id: `failed-${id}`,
  title: row.title,
  detail: `Failed: ${failureWords(error)}`,
  action: 'Open',
  to: '/',
  search: row.opens,
  ...(row.again ? { again: row.again } : {}),
})

/**
 * The maker's runs that failed: pictures, newest first, but not one a later version took the place of; then their
 * newest drawing and their newest 3D model.
 */
export const failuresOf = (
  {
    images,
    drawing,
    mesh,
  }: { readonly images: ReadonlyArray<PlaygroundImage> } & Partial<
    Pick<MakeStartData, 'drawing' | 'mesh'>
  >,
  api: RunAgainApi,
  now: Date,
): ReadonlyArray<Need> => [
  ...worksOf(images)
    .flatMap(({ versions }) => versions.at(-1) ?? [])
    .filter((image) => asksFor(image, now))
    .map((image) =>
      failedRow(image, {
        title: clauseOf(image.prompt ?? 'Uploaded picture'),
        opens: { v: image.id },
        again: againOfPicture(image, api, now),
      }),
    ),
  ...[
    { run: drawing, title: 'Drawing', mode: 'svg' },
    { run: mesh, title: '3D model', mode: '3d' },
  ].flatMap(({ run, title, mode }) =>
    run && asksFor(run, now)
      ? [
          failedRow(run, {
            title,
            opens: { mode, run: run.id },
            again: { ask: () => api.runAgain(run.id) },
          }),
        ]
      : [],
  ),
]

/** What else needs the reader, in order (information-architecture.md, Make: nothing open): reviews, approvals, caps. */
export const needsOf = (
  data: Pick<MakeStartData, 'joins' | 'logins' | 'providers' | 'toReview'>,
  owner: boolean,
): ReadonlyArray<Need> => [
  ...(data.toReview > 0
    ? [
        {
          id: 'review',
          title: `${data.toReview} ${data.toReview === 1 ? 'piece waits' : 'pieces wait'} for review`,
          action: 'Review',
          to: '/review',
        },
      ]
    : []),
  ...(owner && data.joins.length > 0
    ? [
        {
          id: 'joins',
          title: `${data.joins.length} ${data.joins.length === 1 ? 'machine asks' : 'machines ask'} to join`,
          action: 'Review',
          to: '/machines',
        },
      ]
    : []),
  ...(data.logins.length > 0
    ? [
        {
          id: 'logins',
          title: `${data.logins.length} ${data.logins.length === 1 ? 'agent waits' : 'agents wait'} to sign in`,
          action: 'Review',
          to: '/agents',
        },
      ]
    : []),
  ...data.providers
    .filter((provider) => provider.configured && spentShare(provider) >= NEAR_CAP_SHARE)
    .map((provider) => ({
      id: `cap-${provider.provider}`,
      title: `${provider.label} is near its monthly cap`,
      action: owner ? 'Raise' : 'See',
      to: '/settings/keys',
    })),
]

type Changed = { readonly onChanged: () => Promise<void> }

const NeedRow = ({
  need: { title, detail, action, to, search = {}, again },
  onChanged,
}: { need: Need } & Changed) => {
  const { refusal, button } = useRunAgain(again, onChanged)
  return (
    <li className="need">
      <span className="row-text">
        {button ? (
          <Link className="need-title need-opens" to={to} search={search}>
            {title}
          </Link>
        ) : (
          <span className="need-title">{title}</span>
        )}
        {refusal ? (
          <span className="row-refusal" role="alert">
            {refusal}
          </span>
        ) : detail ? (
          <span className="quiet type-label">{detail}</span>
        ) : null}
      </span>
      {button ?? (
        <Link className="pill" data-variant="secondary" to={to} search={search}>
          {action}
        </Link>
      )}
    </li>
  )
}

/** One failure is a row of its own; more stand behind one row, which opens them. */
const Failures = ({ failures, onChanged }: { failures: ReadonlyArray<Need> } & Changed) => {
  const [open, setOpen] = useState(false)
  const reasons = new Set(failures.map((failure) => failure.detail))
  if (failures.length < 2)
    return failures.map((failure) => (
      <NeedRow key={failure.id} need={failure} onChanged={onChanged} />
    ))
  const kind = failures.every(({ search }) => search?.v !== undefined) ? 'pictures' : 'runs'
  return (
    <>
      <li className="need">
        <span className="row-text">
          <span className="need-title">
            {failures.length} {kind} failed
          </span>
          {reasons.size === 1 ? (
            <span className="quiet type-label">{failures[0]?.detail}</span>
          ) : null}
        </span>
        <Pill aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide them' : 'See them'}
        </Pill>
      </li>
      {open
        ? failures.map((failure) => (
            <NeedRow key={failure.id} need={failure} onChanged={onChanged} />
          ))
        : null}
    </>
  )
}

export const Needs = ({
  failures,
  needs,
  onChanged,
}: {
  failures: ReadonlyArray<Need>
  needs: ReadonlyArray<Need>
} & Changed) =>
  failures.length + needs.length === 0 ? (
    <p className="empty-line">Nothing needs you.</p>
  ) : (
    <ul className="rows">
      <Failures failures={failures} onChanged={onChanged} />
      {needs.map((need) => (
        <NeedRow key={need.id} need={need} onChanged={onChanged} />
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
    <ul className="tiles">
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
  api,
  onChanged,
  now,
}: {
  me: Me
  images: ReadonlyArray<PlaygroundImage>
  /** Undefined until it is read. */
  data: MakeStartData | undefined
  api: RunAgainApi
  now: Date
} & Changed) => {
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
          <Needs
            failures={failuresOf({ ...data, images }, api, now)}
            needs={needsOf(data, me.role === 'owner')}
            onChanged={onChanged}
          />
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
