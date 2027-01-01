import { Box } from 'lucide-react'
import { type ComponentType, useEffect, useId, useState } from 'react'
// Make's 3D mode, the Create workflow (information-architecture.md, Make: 3D): a picture becomes a 3D model in
// stages. The composer names the picture and shows the stages as a strip, each disclosing its settings; a run shows
// the stage it is in, and a landed model sits in the viewer with Download and the settings it was made with.
import { inView } from '../../../client/inView'
import { Chip, Pill, SectionHeading } from '../../../design/controls'
import { useKept } from '../../../design/kept'
import type { Pace } from '../../../shared/types/pace'
import type {
  PlaygroundImage,
  PlaygroundMesh,
  PlaygroundMeshModel,
} from '../../../shared/types/playground'
import { RunBar, RunStage } from './create3d/RunStage'
import { Stages } from './create3d/stages'
import { StagePanel, StageStrip } from './create3d/StageStrip'
import { loadPicture } from './editing/browser'
import { Faces } from './faces'
import type { SetParameterDefault } from './parameterControls'
import { PictureChip } from './PictureChip'
import { PictureChoice } from './PictureChoice'
import type { PictureParameters } from './pictureOptions'
import type { PlaygroundApi } from './playgroundApi'
import { faceOf, titleOf, versionInFocus, workInFocus, worksOf } from './thread'
import { TypedParameters } from './typedParameters'
import type { MeshViewerProps } from './viewer/MeshViewer'
import { ModelViewer } from './viewer/ModelViewer'
import { meshModelId, meshSettings } from './words'

/** The chained model is chosen for the maker when the studio has it (playground.md, "3D"). */
const PREFERRED_MODEL_ID = 'trellis2-ultrashape'

type CreateModeProps = {
  readonly runs: ReadonlyArray<PlaygroundMesh>
  readonly models: ReadonlyArray<PlaygroundMeshModel>
  /** Each mesh model's parameters, and how one's default is kept. */
  readonly parameters: PictureParameters
  readonly images: ReadonlyArray<PlaygroundImage>
  readonly chosenId: string | undefined
  /** The 3D model on the stage; none while a new one starts. */
  readonly runId: string | undefined
  readonly api: Pick<PlaygroundApi, 'create3d' | 'runAgain'>
  readonly onPick: (imageId: string) => void
  readonly onRun: (meshId: string) => void
  readonly onNew: () => void
  /** The small versions of the maker's pictures. */
  readonly faces?: Faces
  readonly onStarted: () => Promise<void>
  /** How fast the machines work now. */
  readonly pace: Pace
  readonly now: Date
  /** Reads a picture's bytes through the member's session; a test hands its own. */
  readonly load?: (url: string) => Promise<Blob>
  /** The viewer of a landed model; a test hands one that needs no WebGL. */
  readonly Viewer?: ComponentType<MeshViewerProps>
}

/** A picture of the maker's own, picked for the next run. */
type PickedFile = { readonly file: File; readonly url: string }

/** The picture a run starts from, as the composer names it and reads it. */
type Source = {
  readonly name: string
  readonly url: string
  readonly bytes: () => Promise<Blob>
}

/** What the composer discloses: one stage's settings, or the model picker. */
type Disclosed = { readonly kind: 'stage'; readonly key: string } | { readonly kind: 'models' }

/** The picture of the thread a run starts from: the chosen version, else the last of its work that landed. */
const threadPicture = (
  images: ReadonlyArray<PlaygroundImage>,
  chosenId: string | undefined,
): { readonly name: string; readonly url: string } | undefined => {
  const work = workInFocus(worksOf(images), chosenId)
  if (!work) return undefined
  const focus = versionInFocus(work, chosenId)
  // A running or failed version is not used: the model starts from the last version that landed.
  const landed = focus?.status === 'done' && focus.picturePath ? focus : faceOf(work)
  return landed?.picturePath ? { name: `“${titleOf(work)}”`, url: landed.picturePath } : undefined
}

type Named = { readonly name: string; readonly url: string }

const sourceOf = (
  picked: PickedFile | undefined,
  kept: Named | undefined,
  load: (url: string) => Promise<Blob>,
): Source | undefined => {
  if (picked) return { name: picked.file.name, url: picked.url, bytes: async () => picked.file }
  return kept ? { ...kept, bytes: () => load(kept.url) } : undefined
}

const runWords = (run: PlaygroundMesh) =>
  run.status === 'failed' ? 'failed' : run.status === 'done' ? 'landed' : 'running'

const RunStrip = ({
  runs,
  shownId,
  onShow,
}: {
  runs: ReadonlyArray<PlaygroundMesh>
  shownId: string | undefined
  onShow: (id: string) => void
}) => (
  <ol className="versions" aria-label="3D models">
    {runs.map((run, index) => (
      <li key={run.id} {...inView('Run', run.id)}>
        <button
          type="button"
          className="version"
          aria-label={`Model ${runs.length - index}, ${runWords(run)}`}
          aria-current={run.id === shownId ? 'true' : undefined}
          onClick={() => onShow(run.id)}
        >
          <img src={run.picturePath} alt="" loading="lazy" />
        </button>
      </li>
    ))}
  </ol>
)

const ModelPicker = ({
  id,
  models,
  chosenId,
  onPick,
}: {
  id: string
  models: ReadonlyArray<PlaygroundMeshModel>
  chosenId: string | undefined
  onPick: (id: string) => void
}) => (
  <fieldset className="model-options create-models" id={id}>
    <legend className="type-label">Model</legend>
    {models.map((each) => (
      <label key={each.id} className="create-model">
        <input
          type="radio"
          name={id}
          checked={each.id === chosenId}
          onChange={() => onPick(each.id)}
        />
        <span>{each.displayName}</span>
      </label>
    ))}
  </fieldset>
)

const SourceLine = ({ source }: { source: Source | undefined }) => (
  <span className="create-source quiet type-label">
    {source ? (
      <>
        <img className="create-source-thumb" src={source.url} alt="" width={34} height={34} />
        <span className="create-source-name">From {source.name}</span>
      </>
    ) : (
      'Choose a picture to start.'
    )}
  </span>
)

/** The composer's draft: the model chosen, and what is typed for each model. */
const useDraft = (models: ReadonlyArray<PlaygroundMeshModel>, parameters: PictureParameters) => {
  const [pickedModelId, setPickedModelId] = useKept(meshModelId)
  const [valuesByModel, setValuesByModel] = useKept(meshSettings)
  const model =
    models.find((each) => each.id === pickedModelId) ??
    models.find((each) => each.id === PREFERRED_MODEL_ID) ??
    models[0]
  const modelId = model?.id ?? ''
  const modelParameters = parameters.byModel[modelId] ?? []
  return {
    model,
    modelParameters,
    stages: Stages.of(modelParameters),
    values: valuesByModel[modelId] ?? {},
    setValues: (next: TypedParameters) => setValuesByModel({ ...valuesByModel, [modelId]: next }),
    pickModel: setPickedModelId,
    setDefault: ((key, value, holder) =>
      parameters.setDefault(modelId, key, value, holder)) satisfies SetParameterDefault,
  }
}

type Draft = ReturnType<typeof useDraft>

/** The composer's last row: the picture, the model, where the run starts from, and Create. */
const ComposerBar = ({
  draft,
  models,
  source,
  busy,
  pickerId,
  pickerOpen,
  onPicker,
  onPicked,
  onCreate,
  onNew,
}: {
  draft: Draft
  models: ReadonlyArray<PlaygroundMeshModel>
  source: Source | undefined
  busy: boolean
  pickerId: string
  pickerOpen: boolean
  onPicker: () => void
  onPicked: (file: File) => void
  onCreate: () => void
  /** Leaves the model on the stage; none when nothing is open. */
  onNew: (() => void) | undefined
}) => (
  <div className="composer-bar">
    <PictureChip label="Start from a picture of your own" disabled={busy} onPicked={onPicked} />
    {onNew ? (
      <Chip icon={Box} onClick={onNew}>
        New model
      </Chip>
    ) : null}
    {models.length > 1 && draft.model ? (
      <Chip
        icon={Box}
        aria-expanded={pickerOpen}
        aria-controls={pickerOpen ? pickerId : undefined}
        onClick={onPicker}
      >
        {draft.model.displayName}
      </Chip>
    ) : null}
    <SourceLine source={source} />
    <span className="composer-go">
      <Pill
        variant="primary"
        icon={Box}
        meta={Stages.waitWords(draft.stages, draft.values)}
        disabled={!draft.model || !source || busy}
        onClick={onCreate}
      >
        Create
      </Pill>
    </span>
  </div>
)

/** The composer: the stages with their settings, the model picker, and the bar that starts a run. */
const CreateComposer = ({
  draft,
  models,
  kept,
  api,
  onCreated,
  onNew,
  load,
}: Pick<CreateModeProps, 'models' | 'api'> & {
  draft: Draft
  /** The picture a run starts from when no file is picked. */
  kept: Named | undefined
  onNew: (() => void) | undefined
  onCreated: (meshId: string) => Promise<void>
  load: (url: string) => Promise<Blob>
}) => {
  const panelId = useId()
  const pickerId = useId()
  const [disclosed, setDisclosed] = useState<Disclosed | undefined>()
  const [picked, setPicked] = useState<PickedFile | undefined>()
  const [refusal, setRefusal] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)

  // A picked file's preview lives as long as the pick.
  useEffect(() => () => (picked ? URL.revokeObjectURL(picked.url) : undefined), [picked])

  const { model, stages, values } = draft
  const source = sourceOf(picked, kept, load)
  const openStage =
    disclosed?.kind === 'stage'
      ? stages.find((stage) => stage.key === disclosed.key && Stages.isOn(stage, values))
      : undefined
  const pickerOpen = disclosed?.kind === 'models'

  const create = async () => {
    if (!model || !source) return
    const asked = TypedParameters.read(draft.modelParameters, Stages.asked(stages, values))
    if (!asked.ok) {
      setRefusal(asked.violation)
      return
    }
    setBusy(true)
    try {
      const result = await api.create3d(await source.bytes(), model.id, asked.value)
      setRefusal(result.ok ? undefined : result.error.error)
      if (result.ok) {
        setPicked(undefined)
        await onCreated(result.value.mesh.id)
      }
    } catch {
      setRefusal('The picture could not be read; try again, or start from a file.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="composer create-composer">
      {stages.length > 0 ? (
        <StageStrip
          stages={stages}
          values={values}
          openKey={openStage?.key}
          panelId={panelId}
          onOpen={(key) => setDisclosed(key === undefined ? undefined : { kind: 'stage', key })}
          onValues={draft.setValues}
        />
      ) : null}
      {openStage ? (
        <StagePanel
          id={panelId}
          stage={openStage}
          values={values}
          onValues={draft.setValues}
          onSetDefault={draft.setDefault}
        />
      ) : null}
      {pickerOpen ? (
        <ModelPicker id={pickerId} models={models} chosenId={model?.id} onPick={draft.pickModel} />
      ) : null}
      {refusal ? <output className="composer-refusal">{refusal}</output> : null}
      <ComposerBar
        draft={draft}
        models={models}
        source={source}
        busy={busy}
        pickerId={pickerId}
        pickerOpen={pickerOpen}
        onPicker={() => setDisclosed(pickerOpen ? undefined : { kind: 'models' })}
        onPicked={(chosen) => setPicked({ file: chosen, url: URL.createObjectURL(chosen) })}
        onCreate={() => void create()}
        onNew={onNew}
      />
    </div>
  )
}

export const CreateMode = ({
  runs,
  models,
  parameters,
  images,
  chosenId,
  runId,
  api,
  onPick,
  onRun,
  onNew,
  onStarted,
  faces = Faces.none,
  pace,
  now,
  load = loadPicture,
  Viewer = ModelViewer,
}: CreateModeProps) => {
  const draft = useDraft(models, parameters)
  const shown = runs.find((each) => each.id === runId)
  // A model that is open can be made again from its own picture, until another one is chosen.
  const kept =
    threadPicture(images, chosenId) ??
    (shown ? { name: 'the same picture', url: shown.picturePath } : undefined)
  const shownParameters = parameters.byModel[shown?.modelId ?? ''] ?? []
  const shownModelName =
    models.find((each) => each.id === shown?.modelId)?.displayName ?? shown?.modelId ?? ''
  return (
    <div className="make">
      {shown ? (
        <div className="make-body">
          {runs.length > 1 ? <RunStrip runs={runs} shownId={shown.id} onShow={onRun} /> : null}
          <section className="stage" aria-labelledby="create-title">
            <RunStage
              run={shown}
              stages={Stages.of(shownParameters)}
              modelName={shownModelName}
              api={api}
              onChanged={onStarted}
              pace={pace}
              now={now}
              Viewer={Viewer}
            />
            <RunBar
              run={shown}
              modelName={shownModelName}
              parameters={shownParameters}
              now={now}
              onUseSettings={
                draft.model?.id === shown.modelId
                  ? () => draft.setValues(Stages.typedFrom(shownParameters, shown.parameters))
                  : undefined
              }
            />
          </section>
        </div>
      ) : null}
      <div className="make-composer">
        <CreateComposer
          draft={draft}
          models={models}
          kept={kept}
          api={api}
          load={load}
          onCreated={async (meshId) => {
            await onStarted()
            onRun(meshId)
          }}
          onNew={shown ? onNew : undefined}
        />
      </div>
      <PictureChoice
        title="Start from one of your pictures"
        hint="One object on a plain ground works best."
        images={images}
        faces={faces}
        chosenId={chosenId}
        onPick={onPick}
        now={now}
      />
      {!shown && runs.length > 0 ? (
        <section aria-labelledby="create-history">
          <SectionHeading id="create-history">Your 3D models</SectionHeading>
          <RunStrip runs={runs} shownId={undefined} onShow={onRun} />
        </section>
      ) : null}
    </div>
  )
}
