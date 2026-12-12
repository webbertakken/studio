// Brainstorm's views of a base query (information-architecture.md, Brainstorm): Directions reads the
// canvas in order, Gallery shows the angles' takes, and Kept holds the pins and saved resources.
import { Shuffle, Sparkles, X } from 'lucide-react'
import { Pill, StateWord } from '../../../design/controls'
import { GALLERY_ANGLE_COUNTS, type GalleryAngleCount } from '../../../shared/brainstorm/limits'
import type {
  BrainstormDetail,
  BrainstormIdea,
  BrainstormPicture,
  BrainstormView,
  Lens,
  QueryView,
} from '../../../shared/types/brainstorm'
import type { BrainstormApi } from './brainstormApi'
import { DirectionRow, IdeaCard, PartRefusal, PictureTile } from './parts'

/** The two views of a base query (information-architecture.md, Brainstorm). */
export const SHOWN_VIEWS = ['list', 'gallery'] as const satisfies ReadonlyArray<BrainstormView>
export type ShownView = (typeof SHOWN_VIEWS)[number]

/** The view in the address, else Directions; a pin kept on the Map opens in Directions. */
export const shownViewOf = (asked: string | undefined): ShownView =>
  asked === 'gallery' ? 'gallery' : 'list'

export type CanvasActions = {
  readonly onChoose: (queryId: string) => void
  readonly onOpen: (picture: BrainstormPicture) => void
  readonly onMake: (pictureId: string) => void
  readonly onSaveIdea: (idea: BrainstormIdea) => void
  readonly onExploreIdea: (idea: BrainstormIdea) => void
}

const LENS_LABEL: Readonly<Record<Lens, string>> = { wide: 'Wide', deep: 'Deep' }

export const Directions = ({
  view,
  actions,
  refusal,
  onRetry,
  onShuffle,
  onMore,
}: {
  view: QueryView
  actions: CanvasActions
  refusal: (part: 'directions' | 'ideas' | Lens) => string | null
  onRetry: (part: 'directions' | 'ideas' | Lens) => void
  onShuffle: (lens: Lens) => void
  onMore: () => void
}) => {
  const { parts } = view.query
  return (
    <>
      <section className="brainstorm-section" aria-labelledby="pictures-title">
        <h3 className="type-label quiet" id="pictures-title">
          Pictures of answers
        </h3>
        {(['wide', 'deep'] as const).map((lens) => {
          const pictures = view.pictures.filter((picture) => picture.slot === lens)
          const refused = refusal(lens)
          return (
            <div key={lens} className="lens">
              <div className="lens-bar">
                <span className="type-label">{LENS_LABEL[lens]}</span>
                {pictures.length > 0 ? (
                  <Pill variant="quiet" icon={Shuffle} onClick={() => onShuffle(lens)}>
                    Shuffle
                    <span className="visually-hidden"> the {lens} pictures</span>
                  </Pill>
                ) : null}
              </div>
              {refused ? <PartRefusal sentence={refused} onRetry={() => onRetry(lens)} /> : null}
              <ul className="lens-pictures">
                {pictures.length === 0 && parts[lens].state !== 'failed'
                  ? Array.from({ length: 6 }, (_, index) => (
                      <li
                        key={index}
                        className="idea-picture idea-picture-empty"
                        aria-hidden="true"
                      />
                    ))
                  : pictures.map((picture) => (
                      <li key={picture.id}>
                        <PictureTile
                          picture={picture}
                          onOpen={actions.onOpen}
                          onMake={actions.onMake}
                        />
                      </li>
                    ))}
              </ul>
            </div>
          )
        })}
      </section>
      <section className="brainstorm-section" aria-labelledby="directions-title">
        <h3 className="type-label quiet" id="directions-title">
          Directions
        </h3>
        {refusal('directions') ? (
          <PartRefusal
            sentence={refusal('directions') ?? ''}
            onRetry={() => onRetry('directions')}
          />
        ) : null}
        {refusal('ideas') ? (
          <PartRefusal sentence={refusal('ideas') ?? ''} onRetry={() => onRetry('ideas')} />
        ) : null}
        {view.directions.length === 0 && parts.directions.state === 'writing' ? (
          <p className="quiet">
            <StateWord state="running">Writing four directions</StateWord>
          </p>
        ) : null}
        <ol className="directions">
          {view.directions.map((direction) => (
            <DirectionRow
              key={direction.id}
              direction={direction}
              onChoose={actions.onChoose}
              ideas={
                direction.ideas.length === 0 ? (
                  <p className="quiet type-label">Ideas are being written.</p>
                ) : (
                  <ul className="ideas">
                    {direction.ideas.map((idea) => (
                      <IdeaCard
                        key={idea.id}
                        idea={idea}
                        onOpen={actions.onOpen}
                        onMake={actions.onMake}
                        onSave={actions.onSaveIdea}
                        onExplore={actions.onExploreIdea}
                      />
                    ))}
                  </ul>
                )
              }
            />
          ))}
        </ol>
        {view.directions.length > 0 ? (
          <Pill variant="secondary" icon={Sparkles} onClick={onMore}>
            More directions
          </Pill>
        ) : null}
      </section>
    </>
  )
}

export const Gallery = ({
  view,
  angles,
  actions,
  refusal,
  onRetry,
  onAngles,
}: {
  view: QueryView
  angles: GalleryAngleCount
  actions: CanvasActions
  refusal: string | null
  onRetry: () => void
  onAngles: (angles: GalleryAngleCount) => void
}) => {
  const takes = view.gallery.slice(0, angles * 2)
  const pairs = Array.from({ length: Math.ceil(takes.length / 2) }, (_, index) =>
    takes.slice(index * 2, index * 2 + 2),
  )
  return (
    <section className="brainstorm-section" aria-labelledby="gallery-title">
      <div className="lens-bar">
        <h3 className="type-label quiet" id="gallery-title">
          Angles
        </h3>
        <div className="segmented" role="radiogroup" aria-label="Angles">
          {GALLERY_ANGLE_COUNTS.map((count) => (
            <label key={count} className="segment">
              <input
                type="radio"
                name="gallery-angles"
                value={count}
                checked={angles === count}
                onChange={() => onAngles(count)}
              />
              <span>{count}</span>
            </label>
          ))}
        </div>
      </div>
      {refusal ? <PartRefusal sentence={refusal} onRetry={onRetry} /> : null}
      {pairs.length === 0 && !refusal ? (
        <p className="quiet">
          <StateWord state="running">Writing angles</StateWord>
        </p>
      ) : null}
      <ul className="angles">
        {pairs.map((pair) => (
          <li key={pair[0]?.id} className="angle">
            <div className="angle-takes">
              {pair.map((picture) => (
                <PictureTile
                  key={picture.id}
                  picture={picture}
                  onOpen={actions.onOpen}
                  onMake={actions.onMake}
                />
              ))}
            </div>
            <span className="type-label quiet">{pair[0]?.direction}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export const Kept = ({
  detail,
  api,
  onPin,
  onChanged,
}: {
  detail: BrainstormDetail
  api: Pick<BrainstormApi, 'unpin' | 'unsave'>
  onPin: (queryId: string, view: ShownView) => void
  onChanged: () => Promise<void>
}) => (
  <aside className="brainstorm-kept" aria-labelledby="kept-title">
    <h3 className="type-label quiet" id="kept-title">
      Kept
    </h3>
    {detail.pins.length === 0 && detail.saved.length === 0 ? (
      <p className="quiet type-label">Pin a view or save a picture or an idea to keep it here.</p>
    ) : null}
    {detail.pins.length > 0 ? (
      <ul className="kept-pins" aria-label="Pinned views">
        {detail.pins.map((pin) => (
          <li key={pin.id} className="kept-pin">
            <button
              type="button"
              className="kept-open"
              onClick={() => onPin(pin.queryId, shownViewOf(pin.view))}
            >
              <span>{pin.text}</span>
              <span className="quiet type-label">{pin.directionTitles.join(' · ')}</span>
            </button>
            <Pill variant="quiet" icon={X} onClick={() => void api.unpin(pin.id).then(onChanged)}>
              <span className="visually-hidden">Unpin {pin.text}</span>
            </Pill>
          </li>
        ))}
      </ul>
    ) : null}
    {detail.saved.length > 0 ? (
      <ul className="kept-saved" aria-label="Saved">
        {detail.saved.map((saved) => (
          <li key={saved.id} className="kept-item">
            {saved.kind === 'picture' && saved.picture.imagePath ? (
              <img src={saved.picture.imagePath} alt={saved.picture.direction} loading="lazy" />
            ) : saved.kind === 'idea' ? (
              <button
                type="button"
                className="kept-open"
                onClick={() => onPin(saved.queryId, 'list')}
              >
                {saved.idea.title}
              </button>
            ) : null}
            <Pill
              variant="quiet"
              icon={X}
              onClick={() => void api.unsave(saved.id).then(onChanged)}
            >
              <span className="visually-hidden">Remove from Kept</span>
            </Pill>
          </li>
        ))}
      </ul>
    ) : null}
  </aside>
)
