// The work in focus (DESIGN.md, The work in focus): its versions as thumbnails and the composer
// that continues it in place, or starts a new picture when there is none. The composer's primary
// pill names the next version and its price; a refusal is said in the composer with its recovery.
import { Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { Chip, Composer, type ComposerRefusal, StateWord } from '../../../design/controls'
import { listedPriceUsd } from '../../../shared/hosted/prices'
import { localModelOf, productionRouteOf } from '../../../shared/hosted/routes'
import { type ModelRole, modeOfRole } from '../../../shared/types/modelRoles'
import { Pace } from '../../../shared/types/pace'
import type { PlaygroundImage } from '../../../shared/types/playground'
import { PictureChip } from './PictureChip'
import { NO_PICTURE_PARAMETERS, type PictureParameters, usePictureOptions } from './pictureOptions'
import type { PlaygroundApi } from './playgroundApi'
import { versionNumberOf, type Work } from './thread'
import { pictureWords } from './words'

const usd = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 3,
})

/** The price a run of a role's model is listed at, in words: "free" on the team's machines. */
export const priceWords = (modelId: string | null, role: ModelRole, at: string): string => {
  const route = modelId ? productionRouteOf(modelId) : null
  if (!route || route.kind === 'local') return 'free'
  const price = listedPriceUsd(modelId ?? '', modeOfRole(role), at)
  return price > 0 ? usd.format(price) : 'priced by its provider'
}

/** What a run asks of the maker, said before the press: its price, and the usual time when it is known. */
export const costWords = (modelId: string | null, role: ModelRole, at: string, pace: Pace) =>
  [priceWords(modelId, role, at), Pace.words(pace, localModelOf(modelId))]
    .filter(Boolean)
    .join(' · ')

const versionWords = (image: PlaygroundImage) =>
  image.status === 'failed' ? 'failed' : image.status === 'done' ? 'landed' : 'running'

export const Versions = ({
  work,
  current,
  onPick,
}: {
  work: Work
  current: string | undefined
  onPick: (imageId: string) => void
}) => (
  <ol className="versions" aria-label="Versions">
    {work.versions.map((image, index) => {
      const label = `Version ${index + 1}, ${versionWords(image)}`
      const face = image.picturePath ? (
        <img src={image.picturePath} alt="" loading="lazy" />
      ) : (
        <span className="version-mark">
          <StateWord state={image.status === 'failed' ? 'failed' : 'running'}>
            <span className="visually-hidden">{versionWords(image)}</span>
          </StateWord>
        </span>
      )
      const isCurrent = image.id === current ? 'true' : undefined
      return (
        <li key={image.id}>
          <button
            type="button"
            className="version"
            aria-label={label}
            aria-current={isCurrent}
            onClick={() => onPick(image.id)}
          >
            {face}
          </button>
        </li>
      )
    })}
  </ol>
)

type WorkComposerProps = {
  readonly work: Work | undefined
  readonly focus: PlaygroundImage | undefined
  readonly defaults: Readonly<Record<ModelRole, string | null>>
  readonly api: PlaygroundApi
  /** The parameters of the models the roles run; none: no Options. */
  readonly parameters?: PictureParameters
  /** How fast the machines work now. */
  readonly pace: Pace
  /** After a run starts or a picture is uploaded: the new picture, now in focus. */
  readonly onStarted: (image: PlaygroundImage) => Promise<void>
  /** Leaves the work in focus, so that the composer starts a new picture. */
  readonly onNew: () => void
  readonly now: Date
}

const refusalOf = (result: ApiResult<unknown>): ComposerRefusal | undefined =>
  result.ok ? undefined : { message: result.error.error }

/**
 * Continues the work in focus with a new version, or starts a new picture: from words, or from a
 * picture of the maker's own.
 */
export const WorkComposer = ({
  work,
  focus,
  defaults,
  api,
  parameters = NO_PICTURE_PARAMETERS,
  pace,
  onStarted,
  onNew,
  now,
}: WorkComposerProps) => {
  const [refusal, setRefusal] = useState<ComposerRefusal | undefined>()
  const field = useRef<HTMLTextAreaElement>(null)
  // A running or failed version is not built on: the version continues from the last that landed.
  const base =
    focus?.status === 'done' ? focus : work?.versions.findLast((each) => each.status === 'done')
  const continues = work !== undefined && base !== undefined
  const role: ModelRole = continues ? 'change' : 'generate'
  const next = continues ? versionNumberOf(work, work.versions.at(-1)?.id ?? '') + 1 : 1
  const action = continues ? `Make version ${next}` : 'Make a picture'
  const options = usePictureOptions(defaults[role], parameters)
  const settle = async (result: ApiResult<{ image: PlaygroundImage }>) => {
    setRefusal(refusalOf(result))
    if (!result.ok) return false
    await onStarted(result.value.image)
    return true
  }
  const startNew = () => {
    // The field outlives the work, with its words; the chip that was pressed does not.
    field.current?.focus()
    onNew()
  }
  return (
    <Composer
      words={pictureWords}
      promptRef={field}
      placeholder={
        continues ? 'Say what to change, or start a new picture' : 'Describe a picture to make'
      }
      action={action}
      meta={costWords(defaults[role], role, now.toISOString(), pace)}
      refusal={refusal}
      panel={options.panel}
      onSubmit={async (prompt) => {
        const asked = options.read()
        if (!asked.ok) {
          setRefusal({ message: asked.violation })
          return false
        }
        return settle(
          continues && base
            ? await api.iterate(base.id, prompt, asked.value)
            : await api.generate(prompt, asked.value),
        )
      }}
      chips={
        <>
          <PictureChip
            label="Start from a picture"
            onPicked={(picked) => void api.upload(picked).then(settle)}
          />
          {work ? (
            <Chip icon={Sparkles} onClick={startNew}>
              New picture
            </Chip>
          ) : null}
          {options.chip}
        </>
      }
    />
  )
}
