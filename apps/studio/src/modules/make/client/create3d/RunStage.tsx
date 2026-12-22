// A 3D run on the stage (information-architecture.md, Make: 3D): waiting for a machine, in a stage, failed, or
// landed in the viewer; and under it the run's model, time, seed and the settings it was made with.
import { Download, SlidersHorizontal } from 'lucide-react'
import { type ComponentType, Suspense } from 'react'
import { ago, instantOf } from '../../../../client/time'
import { Pill, StateWord } from '../../../../design/controls'
import type { ParameterDefault } from '../../../../shared/types/modelParameters'
import type { PlaygroundMesh } from '../../../../shared/types/playground'
import { keepPosterIfWanted } from '../../../library/client/keepPoster'
import type { MeshViewerProps } from '../viewer/MeshViewer'
import { type Stage, Stages } from './stages'

const MINUTE_MS = 60_000

/** How long something has run, to the minute: the page reads again far more often than this changes. */
const lasting = (since: string, until: Date): string => {
  const minutes = Math.floor((until.getTime() - instantOf(since).getTime()) / MINUTE_MS)
  return minutes < 1 ? 'under a minute' : `${minutes} min`
}

const loadGlb = async (path: string): Promise<ArrayBuffer> => {
  const response = await fetch(path, { credentials: 'same-origin' })
  if (!response.ok) throw new Error(`the model could not be read (${response.status})`)
  return response.arrayBuffer()
}

const STAGE_WORDS = { waiting: 'waiting', running: 'running', done: 'done' } as const

/** Whether a machine has the run, and for how long. */
const MachineLine = ({ run, staged, now }: { run: PlaygroundMesh; staged: boolean; now: Date }) =>
  run.startedAt === null ? (
    <>
      <StateWord state="waiting">Waiting for a machine</StateWord>
      <span className="quiet type-label">Asked {ago(run.createdAt, now)}.</span>
    </>
  ) : (
    <>
      <StateWord state="running">
        {staged && run.progress === null ? 'Starting' : 'Running'}
      </StateWord>
      <span className="quiet type-label">On a machine for {lasting(run.startedAt, now)}.</span>
    </>
  )

/** A run in flight: its picture, whether a machine has it, and the stage it is in. */
const RunningStage = ({
  run,
  stages,
  now,
}: {
  run: PlaygroundMesh
  stages: ReadonlyArray<Stage>
  now: Date
}) => {
  const states = Stages.states(stages, run.parameters, run.progress)
  const stageSince = run.progress?.at ?? run.startedAt
  return (
    <div className="stage-art create-frame create-running">
      <img className="create-picture" src={run.picturePath} alt="What this model is made from" />
      <output className="create-progress">
        <MachineLine run={run} staged={states.length > 0} now={now} />
        {states.length > 0 ? (
          <ol className="create-stages" aria-label="Progress">
            {states.map((stage) => (
              <li key={stage.name}>
                <StateWord state={stage.state}>{stage.name}</StateWord>
                <span className="quiet type-label">
                  {stage.state === 'running' && stageSince
                    ? `running, ${lasting(stageSince, now)}`
                    : STAGE_WORDS[stage.state]}
                </span>
              </li>
            ))}
          </ol>
        ) : null}
        <span className="quiet type-label">
          A model&apos;s first run on a machine sets it up first (about 15 minutes).
        </span>
      </output>
    </div>
  )
}

export const RunStage = ({
  run,
  stages,
  modelName,
  now,
  Viewer,
}: {
  run: PlaygroundMesh | undefined
  stages: ReadonlyArray<Stage>
  modelName: string
  now: Date
  Viewer: ComponentType<MeshViewerProps>
}) => {
  if (!run) {
    return (
      <div className="stage-art create-frame stage-empty">
        <h2 className="type-title" id="create-title">
          Turn a picture into a 3D model.
        </h2>
        <p className="quiet">One object on a plain ground works best.</p>
      </div>
    )
  }
  if (run.status === 'failed') {
    return (
      <output className="stage-art create-frame stage-empty">
        <StateWord state="failed">This model failed</StateWord>
        <p className="quiet">{run.error ?? 'The run stopped without saying why.'}</p>
      </output>
    )
  }
  if (run.status !== 'done' || !run.modelPath) {
    return <RunningStage run={run} stages={stages} now={now} />
  }
  return (
    <Suspense
      fallback={
        <div className="viewer">
          <div className="stage-art create-frame viewer-frame" aria-busy="true">
            <output className="viewer-note quiet">Loading the viewer</output>
          </div>
        </div>
      }
    >
      <Viewer
        modelPath={run.modelPath}
        loadModel={loadGlb}
        label={`3D model made with ${modelName}`}
        onShown={(draw) => void keepPosterIfWanted(`model.${run.id}`, draw)}
      />
    </Suspense>
  )
}

/** When a run was asked, how long it took once it landed, and its seed. */
const runFacts = (run: PlaygroundMesh, now: Date): string =>
  [
    ago(run.createdAt, now),
    run.settledAt && run.status === 'done'
      ? `made in ${lasting(run.createdAt, instantOf(run.settledAt))}`
      : undefined,
    `seed ${run.seed}`,
  ]
    .filter(Boolean)
    .join(' · ')

/** Under the stage: the run's model, its facts and settings, Use its settings and Download. */
export const RunBar = ({
  run,
  modelName,
  parameters,
  now,
  onUseSettings,
}: {
  run: PlaygroundMesh
  modelName: string
  /** The parameters of the run's model; none for a model without settings. */
  parameters: ReadonlyArray<ParameterDefault>
  now: Date
  /** Fill the composer with the run's settings; absent when the composer is on another model. */
  onUseSettings?: (() => void) | undefined
}) => {
  const madeWith = Stages.madeWith(parameters, run.parameters)
  return (
    <div className="stage-bar">
      <div className="stage-title">
        <h2 className="type-title" id="create-title">
          {modelName}
        </h2>
        <p className="quiet type-label">{runFacts(run, now)}</p>
        {parameters.length > 0 ? (
          <p className="quiet type-label">
            {madeWith.length > 0 ? madeWith.join(' · ') : "The model's own settings"}
          </p>
        ) : null}
      </div>
      <div className="stage-actions">
        {parameters.length > 0 && onUseSettings ? (
          <Pill variant="quiet" icon={SlidersHorizontal} onClick={onUseSettings}>
            Use its settings
          </Pill>
        ) : null}
        {run.modelPath ? (
          <a
            className="pill"
            data-variant="secondary"
            href={run.modelPath}
            download={`model-${run.id}.glb`}
          >
            <Download className="pill-icon" aria-hidden="true" />
            <span>Download</span>
          </a>
        ) : null}
      </div>
    </div>
  )
}
