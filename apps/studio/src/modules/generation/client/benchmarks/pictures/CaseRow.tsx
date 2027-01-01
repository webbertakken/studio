// One case: its original (or the words to make one from) beside what the two models made of it.
import { useEffect, useState } from 'react'
import { Chip, CopyPill, Pill } from '../../../../../design/controls'
import { Segmented } from '../../../../../design/Segmented'
import type {
  ComparedCase,
  ComparedModel,
} from '../../../../../shared/pictureBenchmark/pictureBenchmark'
import { CasePicture, WHOLE, type Zoom } from './CasePicture'
import { type Variant, VARIANTS } from './pictureWords'
import { type Judging, type Look, ResultCell } from './ResultCell'

/** Twice a second the original and the result change places: what differs moves, and the eye catches it. */
const BEAT_MS = 500

const wantsStillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Whether the original lies over the results now: on a beat, or for as long as it is pressed for whoever wants stillness. */
const useFlicker = () => {
  const [isOn, setOn] = useState(false)
  const [isOriginal, setOriginal] = useState(false)
  const [isStill] = useState(wantsStillness)
  useEffect(() => {
    if (!isOn || isStill) return undefined
    const timer = setInterval(() => setOriginal((was) => !was), BEAT_MS)
    return () => clearInterval(timer)
  }, [isOn, isStill])
  return {
    isOn,
    isStill,
    isOriginalShown: isOn && (isStill || isOriginal),
    toggle: () => {
      setOriginal(true)
      setOn(!isOn)
    },
  }
}

/** What stands whole in its column, without a press. */
const SHORT_PROMPT = 320

const Words = ({ one }: { readonly one: ComparedCase }) => {
  const source = one.promptSource
  return (
    <div className="pb-cell">
      {(one.prompt?.length ?? 0) <= SHORT_PROMPT ? (
        <p>{one.prompt}</p>
      ) : (
        <details className="pb-prompt">
          <summary>
            <span className="pb-prompt-start">{one.prompt}</span>
            <span className="text-link">The whole prompt</span>
          </summary>
          <p>{one.prompt}</p>
        </details>
      )}
      {source === null ? null : (
        <a className="text-link" href={source.url} target="_blank" rel="noreferrer noopener">
          {source.author === null ? new URL(source.url).hostname : `By ${source.author}`}
        </a>
      )}
    </div>
  )
}

const Original = ({
  one,
  look,
  onZoom,
}: {
  readonly one: ComparedCase
  readonly look: Look
  readonly onZoom: (zoom: Zoom) => void
}) => (
  <div className="pb-cell">
    {one.original === null ? null : (
      <CasePicture
        file={one.original}
        label={`the original of ${one.title}`}
        size={one}
        boxes={look.hasBoxes ? one.boxes : []}
        zoom={look.zoom}
        onZoom={onZoom}
      />
    )}
    <ol className="pb-asks">
      {one.boxes.map(({ id, expect }) => (
        <li key={id}>{expect}</li>
      ))}
    </ol>
    <details>
      <summary className="text-link">What the models were asked</summary>
      <ol className="pb-asks quiet">
        {one.boxes.map(({ id, instruction }) => (
          <li key={id}>{instruction}</li>
        ))}
      </ol>
    </details>
  </div>
)

type CaseRowProps = {
  readonly one: ComparedCase
  readonly models: readonly ComparedModel[]
  /** A link that opens the page at this case. */
  readonly link: string
  readonly isLinked: boolean
  readonly judging: Judging
}

export const CaseRow = ({ one, models, link, isLinked, judging }: CaseRowProps) => {
  const made = Object.values(one.results)
  const hasComposite = made.some(({ pictures }) => pictures.composite !== null)
  const hasMatched = made.some(({ pictures }) => pictures.matched !== null)
  const [asked, setAsked] = useState<Variant>('composite')
  const [hasBoxes, setHasBoxes] = useState(true)
  const [zoom, setZoom] = useState(WHOLE)
  const flicker = useFlicker()
  const isMade = one.mode === 'generate'
  const variant = isMade ? 'raw' : asked
  const look: Look = { variant, hasBoxes, zoom, isOriginalShown: flicker.isOriginalShown }
  const variants = VARIANTS.filter(({ id }) => id !== 'matched' || hasMatched)
  return (
    <li className="pb-case" id={`case-${one.id}`} data-linked={isLinked || undefined}>
      <div className="pb-case-head">
        <h3 className="type-title">{one.title}</h3>
        <span className="quiet type-label">
          {one.tier}
          {one.baseKind === 'photo' ? ' · photo' : null}
        </span>
        <div className="pb-case-look">
          {zoom.scale === 1 ? null : (
            <Pill variant="quiet" onClick={() => setZoom(WHOLE)}>
              Zoom out
            </Pill>
          )}
          {hasComposite ? (
            <Segmented
              label={`Which picture of ${one.title}`}
              name={`variant-${one.id}`}
              options={variants}
              chosen={hasMatched || asked !== 'matched' ? asked : 'composite'}
              onChoose={setAsked}
            />
          ) : null}
          {isMade ? null : (
            <>
              <Chip aria-pressed={hasBoxes} onClick={() => setHasBoxes(!hasBoxes)}>
                Boxes
              </Chip>
              <Chip aria-pressed={flicker.isOn} onClick={flicker.toggle}>
                {flicker.isStill ? 'Show original' : 'Flicker'}
              </Chip>
            </>
          )}
          <CopyPill variant="quiet" text={link}>
            Copy link
          </CopyPill>
        </div>
      </div>
      <div className="pb-columns">
        {isMade ? <Words one={one} /> : <Original one={one} look={look} onZoom={setZoom} />}
        {models.map((model) => (
          <ResultCell
            key={model.id}
            one={one}
            model={model}
            look={look}
            onZoom={setZoom}
            judging={judging}
          />
        ))}
      </div>
    </li>
  )
}
