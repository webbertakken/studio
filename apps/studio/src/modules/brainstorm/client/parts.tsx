import { Bookmark, BookmarkCheck, ChevronDown, Compass, Download, RotateCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Pill, StateWord } from '../../../design/controls'
import type {
  BrainstormIdea,
  BrainstormPicture,
  DirectionView,
  QueryKind,
} from '../../../shared/types/brainstorm'
// Brainstorm's pieces (information-architecture.md, Brainstorm): a picture tile, the picture dialog,
// an idea card, a direction row and a part's refusal in place.
import { ReportButton } from '../../reports/client/ReportEntry'
import { sentencesOf, useWholeSentences } from './wholeSentences'

export const KIND_LABEL: Readonly<Record<QueryKind, string>> = {
  root: 'Research query',
  broaden: 'Broaden',
  stepBack: 'Step back',
  deepen: 'Deepen',
  typed: 'Your query',
}

/** A picture's state in words, for its tile and its accessible name. */
export const pictureWords = (picture: BrainstormPicture): string => {
  switch (picture.state) {
    case 'done':
      return picture.direction
    case 'failed':
      return `${picture.direction}: failed`
    case 'superseded':
      return `${picture.direction}: set aside`
    case 'running':
      return `${picture.direction}: painting`
    default:
      return `${picture.direction}: waiting for a machine`
  }
}

export const PictureTile = ({
  picture,
  onOpen,
  onMake,
}: {
  picture: BrainstormPicture
  onOpen: (picture: BrainstormPicture) => void
  onMake: (pictureId: string) => void
}) => {
  if (picture.state === 'done' && picture.imagePath)
    return (
      <button
        type="button"
        className="idea-picture"
        aria-label={pictureWords(picture)}
        title={picture.direction}
        onClick={() => onOpen(picture)}
      >
        <img src={picture.imagePath} alt="" loading="lazy" />
      </button>
    )
  if (picture.state === 'failed' || picture.state === 'superseded')
    return (
      <button
        type="button"
        className="idea-picture idea-picture-empty"
        aria-label={`${pictureWords(picture)}; make it again`}
        onClick={() => onMake(picture.id)}
      >
        <RotateCw className="pill-icon" aria-hidden="true" />
        <span className="type-label">Make picture</span>
      </button>
    )
  return (
    <span className="idea-picture idea-picture-empty">
      <StateWord state={picture.state === 'running' ? 'running' : 'waiting'}>
        <span className="visually-hidden">{pictureWords(picture)}</span>
      </StateWord>
    </span>
  )
}

export const PictureDialog = ({
  picture,
  refusal,
  onClose,
  onSave,
  onExplore,
}: {
  picture: BrainstormPicture | null
  /** Why it could not be saved, or taken from Kept. */
  refusal?: string | undefined
  onClose: () => void
  onSave: (picture: BrainstormPicture) => void
  onExplore: (picture: BrainstormPicture) => void
}) => {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (picture && !element.open) element.showModal?.()
    if (!picture && element.open) element.close?.()
  }, [picture])
  return (
    <dialog ref={dialog} className="picture-dialog" aria-label="Picture" onClose={onClose}>
      {picture?.imagePath ? (
        <>
          <img src={picture.imagePath} alt={picture.prompt} />
          <div className="picture-dialog-words">
            <div className="picture-dialog-head">
              <h2 className="type-title">{picture.direction}</h2>
              <ReportButton dialog="A picture" />
            </div>
            <p className="quiet">{picture.prompt}</p>
          </div>
          <div className="row-actions">
            <Pill
              icon={picture.saved ? BookmarkCheck : Bookmark}
              aria-pressed={picture.saved ? 'true' : 'false'}
              onClick={() => onSave(picture)}
            >
              {picture.saved ? 'Saved' : 'Save'}
            </Pill>
            <Pill icon={Compass} onClick={() => onExplore(picture)}>
              Explore
            </Pill>
            <a className="pill" data-variant="secondary" href={picture.imagePath} download>
              <Download className="pill-icon" aria-hidden="true" />
              <span>Download</span>
            </a>
            <Pill variant="quiet" onClick={onClose}>
              Close
            </Pill>
            {refusal === undefined ? null : (
              <span className="row-refusal" role="alert">
                {refusal}
              </span>
            )}
          </div>
        </>
      ) : null}
    </dialog>
  )
}

export const IdeaCard = ({
  idea,
  onOpen,
  onMake,
  onSave,
  onExplore,
}: {
  idea: BrainstormIdea
  onOpen: (picture: BrainstormPicture) => void
  onMake: (pictureId: string) => void
  onSave: (idea: BrainstormIdea) => void
  onExplore: (idea: BrainstormIdea) => void
}) => {
  const { ref, shown, rest } = useWholeSentences<HTMLParagraphElement>(idea.body)
  return (
    <li className="idea">
      <div className="idea-head">
        {idea.picture ? (
          <PictureTile picture={idea.picture} onOpen={onOpen} onMake={onMake} />
        ) : null}
        <h4 className="idea-title">{idea.title}</h4>
      </div>
      <p ref={ref} className="idea-body" title={idea.body}>
        {shown}
        {rest ? <span className="visually-hidden"> {rest}</span> : null}
      </p>
      <div className="row-actions">
        <Pill
          variant="quiet"
          icon={idea.saved ? BookmarkCheck : Bookmark}
          aria-pressed={idea.saved ? 'true' : 'false'}
          onClick={() => onSave(idea)}
        >
          {idea.saved ? 'Saved' : 'Save'}
          <span className="visually-hidden"> {idea.title}</span>
        </Pill>
        <Pill variant="quiet" icon={Compass} onClick={() => onExplore(idea)}>
          Explore
          <span className="visually-hidden"> {idea.title}</span>
        </Pill>
      </div>
    </li>
  )
}

/** What Explore on an idea asks: its title and its first sentence. */
export const exploreTextOf = (idea: BrainstormIdea): string =>
  [idea.title, sentencesOf(idea.body)[0] ?? ''].filter(Boolean).join(': ')

export const DirectionRow = ({
  direction,
  onChoose,
  ideas,
}: {
  direction: DirectionView
  onChoose: (queryId: string) => void
  ideas: React.ReactNode
}) => {
  const [open, setOpen] = useState(true)
  const regionId = `ideas-of-${direction.id}`
  return (
    <li className="direction">
      <button type="button" className="direction-choose" onClick={() => onChoose(direction.id)}>
        <span className="type-label quiet">{KIND_LABEL[direction.kind]}</span>
        <span className="direction-title">{direction.title}</span>
        <span className="quiet">{direction.text}</span>
      </button>
      <button
        type="button"
        className="direction-toggle type-label"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen(!open)}
      >
        <ChevronDown className="pill-icon" data-open={open} aria-hidden="true" />
        Ideas
        <span className="visually-hidden"> of {direction.title}</span>
      </button>
      <div id={regionId} hidden={!open}>
        {ideas}
      </div>
    </li>
  )
}

/** A part's refusal in place, with Retry (brainstorming.md, States and errors). */
export const PartRefusal = ({ sentence, onRetry }: { sentence: string; onRetry: () => void }) => (
  <output className="part-refusal">
    <StateWord state="failed">{sentence}</StateWord>
    <Pill variant="quiet" icon={RotateCw} onClick={onRetry}>
      Retry
    </Pill>
  </output>
)
