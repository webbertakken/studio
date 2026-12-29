// Brainstorm (information-architecture.md, Brainstorm): the member's brainstorms, and one base query
// read in order (Directions) or as angles (Gallery), with the pins and saved resources kept beside it.
import { Link } from '@tanstack/react-router'
import { Pin, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ago } from '../../../client/time'
import { Composer, type ComposerRefusal, Pill, StateWord } from '../../../design/controls'
import { REFUSAL_SENTENCES } from '../../../shared/brainstorm/refusals'
import {
  type BrainstormDetail,
  type BrainstormPicture,
  type BrainstormSummary,
  PICTURE_STYLE_IDS,
  type PictureStyle,
} from '../../../shared/types/brainstorm'
import { useToast } from '../../../shell/toasts'
import { type BrainstormApi, refusalOf, sentenceOf } from './brainstormApi'
import { exploreTextOf, PictureDialog } from './parts'
import { useQueryView } from './useQueryView'
import { type CanvasActions, Directions, Gallery, Kept, SHOWN_VIEWS, type ShownView } from './views'

const VIEW_LABEL: Readonly<Record<ShownView, string>> = { list: 'Directions', gallery: 'Gallery' }

const STYLE_LABEL: Readonly<Record<PictureStyle, string>> = {
  illustration: 'Illustration',
  photo: 'Photo',
  sketch: 'Sketch',
  render3d: '3D render',
}

/** A thrown refusal as the composer says it. */
export const composerRefusalOf = (error: unknown): ComposerRefusal => {
  const code = refusalOf(error)
  return { message: code === null ? sentenceOf(error) : REFUSAL_SENTENCES[code] }
}

export const BrainstormList = ({
  brainstorms,
  api,
  onOpen,
  onRemoved,
  now,
}: {
  brainstorms: ReadonlyArray<BrainstormSummary>
  api: Pick<BrainstormApi, 'start' | 'remove'>
  onOpen: (brainstorm: BrainstormDetail) => void
  onRemoved: () => Promise<void>
  now: Date
}) => {
  const [refusal, setRefusal] = useState<ComposerRefusal | undefined>()
  const [removing, setRemoving] = useState<string | null>(null)
  const [removal, setRemoval] = useState<{ readonly busy: boolean; readonly why?: string }>()
  const remove = async (id: string) => {
    setRemoval({ busy: true })
    try {
      await api.remove(id)
    } catch (error) {
      setRemoval({ busy: false, why: composerRefusalOf(error).message })
      return
    }
    setRemoval(undefined)
    setRemoving(null)
    await onRemoved()
  }
  return (
    <div className="brainstorm-list">
      <Composer
        placeholder="Ask a question to explore: a problem, an area, a what-if"
        action="Start brainstorming"
        meta="free"
        refusal={refusal}
        onSubmit={async (query) => {
          try {
            onOpen(await api.start(query))
            return true
          } catch (error) {
            setRefusal(composerRefusalOf(error))
            return false
          }
        }}
      />
      {brainstorms.length === 0 ? (
        <p className="quiet">
          Nothing explored yet. A question grows into directions, ideas and pictures.
        </p>
      ) : (
        <ul className="brainstorm-rows" aria-label="Your brainstorms">
          {brainstorms.map((brainstorm) => (
            <li key={brainstorm.id} className="take">
              <Link
                className="take-words brainstorm-open"
                to="/brainstorm/$brainstormId"
                params={{ brainstormId: brainstorm.id }}
              >
                <span className="take-prompt">{brainstorm.title}</span>
                <span className="quiet type-label">{ago(brainstorm.updatedAt, now)}</span>
              </Link>
              {removing === brainstorm.id ? (
                <span className="row-actions">
                  <Pill
                    variant="secondary"
                    icon={Trash2}
                    disabled={removal?.busy ?? false}
                    onClick={() => void remove(brainstorm.id)}
                  >
                    Remove for good
                  </Pill>
                  <Pill variant="quiet" onClick={() => setRemoving(null)}>
                    Keep
                  </Pill>
                  {removal?.why === undefined ? null : (
                    <span className="row-refusal" role="alert">
                      {removal.why}
                    </span>
                  )}
                </span>
              ) : (
                <Pill
                  variant="quiet"
                  icon={Trash2}
                  onClick={() => {
                    setRemoval(undefined)
                    setRemoving(brainstorm.id)
                  }}
                >
                  <span className="visually-hidden">Remove {brainstorm.title}</span>
                </Pill>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export const BrainstormCanvas = ({
  detail,
  queryId,
  view: shownView,
  api,
  onMove,
  onDetailChanged,
}: {
  detail: BrainstormDetail
  queryId: string
  view: ShownView
  api: BrainstormApi
  /** Make another query the base query, or show another view; a new history entry. */
  onMove: (move: { readonly q?: string; readonly view?: ShownView }) => void
  onDetailChanged: () => Promise<void>
}) => {
  const canvas = useQueryView(api, {
    brainstormId: detail.id,
    queryId,
    galleryAngles: shownView === 'gallery' ? detail.galleryAngles : null,
  })
  const [opened, setOpened] = useState<BrainstormPicture | null>(null)
  const [refusal, setRefusal] = useState<ComposerRefusal | undefined>()
  const [unsaved, setUnsaved] = useState<string | undefined>()
  const notify = useToast()
  const openedNow = useRef(opened)
  useEffect(() => {
    openedNow.current = opened
  }, [opened])
  const view = canvas.view
  const ask = async (parentId: string, text: string) => {
    try {
      const query = await api.ask(detail.id, parentId, text)
      setRefusal(undefined)
      onMove({ q: query.id })
      return true
    } catch (error) {
      setRefusal(composerRefusalOf(error))
      return false
    }
  }
  const keep = async (kind: 'picture' | 'idea', id: string, saved: boolean) => {
    const existing = detail.saved.find((each) =>
      each.kind === 'picture' ? each.picture.id === id : each.idea.id === id,
    )
    if (saved && existing) await api.unsave(existing.id)
    else if (!saved) await api.save(detail.id, kind, id)
    await Promise.all([onDetailChanged(), canvas.reread()])
  }
  const keepOpened = async (picture: BrainstormPicture) => {
    setUnsaved(undefined)
    setOpened({ ...picture, saved: !picture.saved })
    try {
      await keep('picture', picture.id, picture.saved)
    } catch (error) {
      if (openedNow.current?.id !== picture.id) throw error
      setOpened(picture)
      setUnsaved(composerRefusalOf(error).message)
    }
  }
  /** A press on the canvas can stand far from the top, so a toast says that it failed. */
  const attempt = async (press: () => Promise<unknown>) => {
    try {
      await press()
    } catch (error) {
      notify({ level: 'error', message: composerRefusalOf(error).message })
    }
  }
  const change = (call: () => Promise<unknown>) =>
    void attempt(async () => {
      await call()
      await onDetailChanged()
    })
  const actions: CanvasActions = {
    onChoose: (id) => onMove({ q: id }),
    onOpen: (picture) => {
      setUnsaved(undefined)
      setOpened(picture)
    },
    onMake: (id) => void attempt(() => canvas.makePicture(id)),
    onSaveIdea: (idea) => void attempt(() => keep('idea', idea.id, idea.saved)),
    onExploreIdea: (idea) => void ask(idea.queryId, exploreTextOf(idea)),
  }
  return (
    <div className="brainstorm">
      <div className="brainstorm-main">
        {view && view.trail.length > 1 ? (
          <nav aria-label="Trail" className="trail type-label">
            <ol>
              {view.trail.map((step, index) => (
                <li key={step.id}>
                  {index === view.trail.length - 1 ? (
                    <span aria-current="page">{step.title}</span>
                  ) : (
                    <button type="button" onClick={() => onMove({ q: step.id })}>
                      {step.title}
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        <h2 className="brainstorm-title">{view?.query.text ?? detail.title}</h2>
        <div className="brainstorm-bar">
          <div className="segmented" role="radiogroup" aria-label="View">
            {SHOWN_VIEWS.map((each) => (
              <label key={each} className="segment">
                <input
                  type="radio"
                  name="brainstorm-view"
                  value={each}
                  checked={shownView === each}
                  onChange={() => onMove({ view: each })}
                />
                <span>{VIEW_LABEL[each]}</span>
              </label>
            ))}
          </div>
          <label className="chip">
            <span>Style</span>
            <select
              className="chip-select"
              value={detail.pictureStyle}
              onChange={(event) => {
                const style = PICTURE_STYLE_IDS.find((each) => each === event.target.value)
                if (style) change(() => api.change(detail.id, { pictureStyle: style }))
              }}
            >
              {PICTURE_STYLE_IDS.map((style) => (
                <option key={style} value={style}>
                  {STYLE_LABEL[style]}
                </option>
              ))}
            </select>
          </label>
          <Pill
            variant="quiet"
            icon={Pin}
            onClick={() => change(() => api.pin(detail.id, queryId, shownView))}
          >
            Pin this view
          </Pill>
        </div>
        <Composer
          placeholder="Ask something under this query"
          action="Ask"
          meta="free"
          refusal={refusal}
          onSubmit={(text) => ask(queryId, text)}
        />
        <output className="visually-hidden" aria-live="polite">
          {canvas.announcement}
        </output>
        {canvas.waitingForWorker ? (
          <p className="quiet type-label">
            No machine has picked up these pictures yet; they start when one is free.
          </p>
        ) : null}
        {view === null ? (
          <p className="quiet">
            <StateWord state="running">Reading this query</StateWord>
          </p>
        ) : shownView === 'gallery' ? (
          <Gallery
            view={view}
            angles={detail.galleryAngles}
            actions={actions}
            refusal={canvas.refusalOf({ queryId, part: 'gallery' })}
            onRetry={() => void canvas.retry({ queryId, part: 'gallery' })}
            onAngles={(count) => change(() => api.change(detail.id, { galleryAngles: count }))}
          />
        ) : (
          <Directions
            view={view}
            actions={actions}
            refusal={(part) => canvas.refusalOf({ queryId, part })}
            onRetry={(part) => void canvas.retry({ queryId, part })}
            onShuffle={(lens) => void canvas.shuffle(lens)}
            onMore={() => void canvas.moreDirections()}
          />
        )}
      </div>
      <Kept
        detail={detail}
        onPin={(q, each) => onMove({ q, view: each })}
        onUnpin={(pinId) => change(() => api.unpin(pinId))}
        onUnsave={(savedId) => change(() => api.unsave(savedId))}
      />
      <PictureDialog
        picture={opened}
        refusal={unsaved}
        onClose={() => setOpened(null)}
        onSave={(picture) => void attempt(() => keepOpened(picture))}
        onExplore={(picture) => {
          setOpened(null)
          void ask(queryId, picture.direction)
        }}
      />
    </div>
  )
}
