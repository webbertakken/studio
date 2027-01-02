// The benchmark of picture models (picture-benchmark.md): for each kind of work two models side by side, how they stand
// over all cases, and what each made of every case.
import { startTransition, useEffect, useId, useOptimistic, useRef, useState } from 'react'
import { Segmented } from '../../../../../design/Segmented'
import { ShowMore } from '../../../../../design/ShowMore'
import type {
  Comparison,
  ComparedModel,
} from '../../../../../shared/pictureBenchmark/pictureBenchmark'
import { BENCH_MODES } from '../../../../../shared/types/bench'
import { CaseRow } from './CaseRow'
import type { PicturesPlace } from './picturesApi'
import { MODE_WORDS, optionWords } from './pictureWords'
import type { Judging } from './ResultCell'
import { RichText } from './richText'
import { AllNumbers, StandingOf, type Work } from './Standings'
import './pictures.css'

/** So many cases more at a time: each holds three large pictures. */
const AT_ONCE = 4

const MODES = BENCH_MODES.map((id) => ({ id, label: MODE_WORDS[id].name }))

const optionsOf = (some: readonly ComparedModel[]) =>
  some.map((model) => (
    <option key={model.id} value={model.id}>
      {optionWords(model)}
    </option>
  ))

const ModelChoice = ({
  label,
  chosen,
  models,
  onChoose,
}: {
  readonly label: string
  readonly chosen: string
  readonly models: readonly ComparedModel[]
  readonly onChoose: (model: string) => void
}) => {
  const id = useId()
  const { ran = [], never = [] } = Object.groupBy(models, ({ standing }) =>
    standing.run > 0 ? 'ran' : 'never',
  )
  return (
    <div className="pb-choice">
      <label className="visually-hidden" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="field"
        value={chosen}
        onChange={(event) => onChoose(event.target.value)}
      >
        {ran.length === 0 ? null : <optgroup label="Tested">{optionsOf(ran)}</optgroup>}
        {never.length === 0 ? null : <optgroup label="Not tested">{optionsOf(never)}</optgroup>}
      </select>
    </div>
  )
}

/** Scrolls to the case a link names, once. */
const useLinkedCase = (caseId: string | null) => {
  const reached = useRef<string | null>(null)
  useEffect(() => {
    if (caseId === null || reached.current === caseId) return
    const row = document.getElementById(`case-${caseId}`)
    if (row === null) return
    reached.current = caseId
    row.scrollIntoView({ block: 'start' })
  })
}

type PicturesProps = {
  readonly shown: Comparison
  readonly place: PicturesPlace
  /** Done once the page shows it. */
  readonly onMove: (place: PicturesPlace) => Promise<void>
  /** The address of a place, for a link. */
  readonly linkTo: (place: PicturesPlace) => string
  readonly work: Work
  readonly judging: Judging
}

/** The models that do the work or should, where neither side shows them: a press compares them. */
const Elsewhere = ({
  shown: { models, chosen, recommended, pair },
  onCompare,
}: {
  readonly shown: Comparison
  readonly onCompare: (model: string) => void
}) => {
  const isShown = (id: string) => id === pair.reference || id === pair.other
  const named = (words: string, id: string) => {
    const model = models.find((one) => one.id === id)
    return (
      <p>
        {words}{' '}
        {model === undefined ? (
          id
        ) : (
          <button type="button" className="text-link" onClick={() => onCompare(id)}>
            {model.label}
          </button>
        )}
      </p>
    )
  }
  return (
    <>
      {chosen === null ? (
        <p>No model does this yet.</p>
      ) : isShown(chosen.modelId) ? null : (
        named('At work:', chosen.modelId)
      )}
      {recommended === null ? (
        <p className="quiet">Nothing is recommended yet.</p>
      ) : isShown(recommended.modelId) ? null : (
        named('Recommended:', recommended.modelId)
      )}
    </>
  )
}

export const Pictures = ({ shown, place, onMove, linkTo, work, judging }: PicturesProps) => {
  const { mode, models, pair, cases, caseCount, recommended } = shown
  /** What was pressed, on the controls at once; the cases follow when they are read. */
  const [asked, setAsked] = useOptimistic({ mode, ...pair })
  const move = (next: PicturesPlace) =>
    startTransition(async () => {
      setAsked(next)
      await onMove(next)
    })
  const [most, setMost] = useState(AT_ONCE)
  const linkedAt = cases?.findIndex(({ id }) => id === place.caseId) ?? -1
  const count = Math.max(most, linkedAt + 1)
  useLinkedCase(place.caseId)
  const compared = [pair.reference, pair.other].flatMap(
    (id) => models.find((model) => model.id === id) ?? [],
  )
  const compare = (next: Partial<Pick<PicturesPlace, 'reference' | 'other'>>) =>
    move({ mode, reference: asked.reference, other: asked.other, caseId: null, ...next })
  const mayOpen = cases !== null
  return (
    <div className="pb">
      <div className="pb-bar">
        <Segmented
          label="What the models do"
          name="benchmark-mode"
          options={MODES}
          chosen={asked.mode}
          onChoose={(next) => {
            setMost(AT_ONCE)
            move({ mode: next, reference: null, other: null, caseId: null })
          }}
        />
        {asked.reference === null ? null : (
          <ModelChoice
            label="One model"
            chosen={asked.reference}
            models={models}
            onChoose={(reference) => compare({ reference })}
          />
        )}
        {asked.other === null ? null : (
          <ModelChoice
            label="The other model"
            chosen={asked.other}
            models={models}
            onChoose={(other) => compare({ other })}
          />
        )}
      </div>
      {caseCount === 0 ? (
        <p className="empty-line">
          No case was brought in yet. The owner’s agent does that with{' '}
          <code>yarn studio benchmark push</code>.
        </p>
      ) : (
        <>
          <div className="pb-columns pb-standings">
            <div className="pb-about">
              <Elsewhere shown={shown} onCompare={(other) => compare({ other })} />
            </div>
            {compared.map((model) => (
              <StandingOf
                key={model.id}
                model={model}
                shown={shown}
                work={
                  mayOpen
                    ? {
                        ...work,
                        onGiven: async () => {
                          // Who is at work decides the pair, so this one is named before it changes.
                          compare({})
                          await work.onGiven()
                        },
                      }
                    : null
                }
              />
            ))}
          </div>
          <div className="pb-more">
            {recommended === null || recommended.reasoning === null ? null : (
              <details>
                <summary className="text-link">
                  Why{' '}
                  {models.find(({ id }) => id === recommended.modelId)?.label ??
                    recommended.modelId}{' '}
                  is recommended
                </summary>
                <RichText>{recommended.reasoning}</RichText>
              </details>
            )}
            <AllNumbers models={compared} mode={mode} />
          </div>
        </>
      )}
      {cases === null || caseCount === 0 ? null : (
        <>
          <h2 className="visually-hidden">The cases</h2>
          <ul className="pb-cases">
            {cases.slice(0, count).map((one) => (
              <CaseRow
                key={one.id}
                one={one}
                models={compared}
                link={linkTo({ ...place, mode, ...pair, caseId: one.id })}
                isLinked={one.id === place.caseId}
                judging={judging}
              />
            ))}
          </ul>
          {count < cases.length ? (
            <ShowMore
              reading={false}
              unread={false}
              growsFrom={count}
              onMore={() => setMost(count + AT_ONCE)}
            />
          ) : null}
        </>
      )}
    </div>
  )
}
