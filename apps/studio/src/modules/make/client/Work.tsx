// The work in focus (DESIGN.md, The work in focus): its versions as thumbnails and the composer
// that continues it in place, shared by Home and Make. The composer's primary pill names the next
// version and its price; a refusal is said in the composer with its recovery.
import { Link } from '@tanstack/react-router'
import { ImagePlus, Sparkles } from 'lucide-react'
import { useRef, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import { Chip, Composer, type ComposerRefusal, StateWord } from '../../../design/controls'
import { listedPriceUsd } from '../../../shared/hosted/prices'
import { productionRouteOf } from '../../../shared/hosted/routes'
import { type ModelRole, modeOfRole } from '../../../shared/types/modelRoles'
import type { PlaygroundImage } from '../../../shared/types/playground'
import { NO_PICTURE_PARAMETERS, type PictureParameters, usePictureOptions } from './pictureOptions'
import type { PlaygroundApi } from './playgroundApi'
import { versionNumberOf, type Work } from './thread'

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

const versionWords = (image: PlaygroundImage) =>
  image.status === 'failed' ? 'failed' : image.status === 'done' ? 'landed' : 'running'

export const Versions = ({
  work,
  current,
  linked,
  onPick,
}: {
  work: Work
  current: string | undefined
  /** Home links each version to Make; Make picks it in place. */
  linked?: boolean
  onPick?: (imageId: string) => void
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
          {linked ? (
            <Link
              className="version"
              to="/make"
              search={{ v: image.id }}
              aria-label={label}
              aria-current={isCurrent}
            >
              {face}
            </Link>
          ) : (
            <button
              type="button"
              className="version"
              aria-label={label}
              aria-current={isCurrent}
              onClick={() => onPick?.(image.id)}
            >
              {face}
            </button>
          )}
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
  /** The parameters of the models the roles run; none (Home): no Options. */
  readonly parameters?: PictureParameters
  /** The words of another work: the composer starts a new picture with them, to change and run. */
  readonly startWith?: string | undefined
  /** After a run starts or a picture is uploaded: the new picture, now in focus. */
  readonly onStarted: (image: PlaygroundImage) => Promise<void>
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
  startWith,
  onStarted,
  now,
}: WorkComposerProps) => {
  const [fresh, setFresh] = useState(startWith !== undefined)
  const [refusal, setRefusal] = useState<ComposerRefusal | undefined>()
  const file = useRef<HTMLInputElement>(null)
  // A running or failed version is not built on: the version continues from the last that landed.
  const base =
    focus?.status === 'done' ? focus : work?.versions.findLast((each) => each.status === 'done')
  const continues = !fresh && work !== undefined && base !== undefined
  const role: ModelRole = continues ? 'change' : 'generate'
  const next = continues ? versionNumberOf(work, work.versions.at(-1)?.id ?? '') + 1 : 1
  const action = continues ? `Make version ${next}` : 'Make a picture'
  const options = usePictureOptions(defaults[role], parameters)
  const settle = async (result: ApiResult<{ image: PlaygroundImage }>) => {
    setRefusal(refusalOf(result))
    if (!result.ok) return false
    setFresh(false)
    await onStarted(result.value.image)
    return true
  }
  const upload = async (picked: File | undefined) => {
    if (picked) await settle(await api.upload(picked))
  }
  return (
    <Composer
      startWith={startWith}
      placeholder={
        continues ? 'Say what to change, or start a new picture' : 'Describe a picture to make'
      }
      action={action}
      meta={priceWords(defaults[role], role, now.toISOString())}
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
          <Chip icon={ImagePlus} onClick={() => file.current?.click()}>
            Picture
          </Chip>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="visually-hidden"
            tabIndex={-1}
            aria-label="Start from a picture"
            onChange={(event) => void upload(event.target.files?.[0])}
          />
          {work && !fresh ? (
            <Chip icon={Sparkles} aria-pressed="false" onClick={() => setFresh(true)}>
              New picture
            </Chip>
          ) : null}
          {fresh ? (
            <Chip icon={Sparkles} aria-pressed="true" onClick={() => setFresh(false)}>
              New picture
            </Chip>
          ) : null}
          {options.chip}
        </>
      }
    />
  )
}
