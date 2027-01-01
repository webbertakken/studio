import { ListMusic, Mic, Music2, Repeat, SlidersHorizontal, X } from 'lucide-react'
import { type FormEvent, type RefObject, useId, useRef, useState } from 'react'
import { Chip, type ComposerRefusal, Pill, runOnModifiedEnter } from '../../../design/controls'
import type { MusicModel } from '../../../shared/music/songs'
import { SONG_TITLE_MAX } from '../../../shared/music/songWords'
import type { ParameterValue } from '../../../shared/types/modelParameters'
import { MusicLimits } from '../../../shared/types/music'
// Make: Music's composer for a music model (information-architecture.md, Make: Music): the description first; lyrics
// with a palette of section tags, Instrumental, the length and the takes as chips; everything else behind Options.
import type { DefaultHolder } from './parameterControls'
import { lengthWords, SECTION_TAGS, SongDraft, songLengths, withSectionTag } from './songDraft'
import { SongOptions } from './songOptions'

const LyricsEditor = ({
  lyrics,
  used,
  onLyrics,
}: {
  lyrics: string
  used: number
  onLyrics: (lyrics: string) => void
}) => {
  const id = useId()
  const area = useRef<HTMLTextAreaElement>(null)
  const addTag = (tag: string) => {
    const at = area.current?.selectionStart ?? lyrics.length
    const next = withSectionTag(lyrics, at, tag)
    onLyrics(next.lyrics)
    requestAnimationFrame(() => {
      area.current?.focus()
      area.current?.setSelectionRange(next.caret, next.caret)
    })
  }
  return (
    <div className="song-lyrics">
      <div className="song-lyrics-bar">
        <label htmlFor={id} className="type-label">
          Lyrics
        </label>
        <fieldset className="song-tags">
          <legend className="visually-hidden">Add a section</legend>
          {SECTION_TAGS.map((tag) => (
            <button key={tag} type="button" className="song-tag" onClick={() => addTag(tag)}>
              [{tag}]
            </button>
          ))}
        </fieldset>
        <span
          className="quiet type-label song-count"
          data-over={used > MusicLimits.maxTextChars ? 'true' : undefined}
        >
          {used} / {MusicLimits.maxTextChars}
        </span>
      </div>
      <textarea
        id={id}
        ref={area}
        className="song-text"
        rows={6}
        placeholder={
          '[Verse 1 - Soft Vocal, Piano]\nOne phrase a line, as it is sung\n\n[Chorus - Full Band]\nWrite the chorus out each time it returns'
        }
        value={lyrics}
        aria-keyshortcuts="Control+Enter Meta+Enter"
        onKeyDown={runOnModifiedEnter}
        onChange={(event) => onLyrics(event.target.value)}
      />
    </div>
  )
}

/** The song a cover follows, said above its description, with a way out of it. */
const CoverLine = ({ of, onStop }: { of: string; onStop: () => void }) => (
  <p className="song-cover type-label">
    <Mic className="inline-icon" aria-hidden="true" />
    <span>
      Cover of <q>{of}</q>: its melody and lyrics, in the style you describe
    </span>
    <button type="button" className="pill" data-variant="quiet" onClick={onStop}>
      <X className="pill-icon" aria-hidden="true" />
      <span className="visually-hidden">Stop covering</span>
    </button>
  </p>
)

/** A chip holding a select: the length, the takes. */
const SelectChip = ({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: ReadonlyArray<{ readonly value: string; readonly words: string }>
  onChange: (value: string) => void
}) => {
  const id = useId()
  return (
    <label className="chip" htmlFor={id}>
      <span>{label}</span>
      <select
        id={id}
        className="chip-select"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.words}
          </option>
        ))}
      </select>
    </label>
  )
}

const ComposerBar = ({
  draft,
  maxSeconds,
  lyricsOpen,
  optionsOpen,
  optionsId,
  busy,
  onDraft,
  onLyrics,
  onOptions,
}: {
  draft: SongDraft
  maxSeconds: number
  lyricsOpen: boolean
  optionsOpen: boolean
  optionsId: string
  busy: boolean
  onDraft: (draft: SongDraft) => void
  onLyrics: () => void
  onOptions: () => void
}) => {
  const set = (change: Partial<SongDraft>) => onDraft({ ...draft, ...change })
  const optionsSet = SongDraft.optionsSet(draft) + (draft.score.trim() === '' ? 0 : 1)
  const lengths = songLengths(draft, maxSeconds)
  return (
    <div className="composer-bar song-bar">
      <Chip
        icon={ListMusic}
        aria-expanded={lyricsOpen && !draft.instrumental}
        disabled={draft.instrumental}
        onClick={onLyrics}
      >
        Lyrics
      </Chip>
      <Chip
        icon={Music2}
        aria-pressed={draft.instrumental ? 'true' : 'false'}
        onClick={() => set({ instrumental: !draft.instrumental })}
      >
        Instrumental
      </Chip>
      <Chip
        icon={Repeat}
        aria-pressed={draft.loop ? 'true' : 'false'}
        onClick={() => onDraft(SongDraft.withLoop(draft, !draft.loop))}
      >
        Loopable
      </Chip>
      <SelectChip
        label="Length"
        value={draft.seconds === null ? '' : String(draft.seconds)}
        options={lengths.map((seconds) => ({
          value: seconds === null ? '' : String(seconds),
          words: lengthWords(seconds),
        }))}
        onChange={(value) => set({ seconds: value === '' ? null : Number(value) })}
      />
      <SelectChip
        label="Takes"
        value={String(draft.variations)}
        options={Array.from({ length: MusicLimits.maxVariations }, (_, index) => ({
          value: String(index + 1),
          words: String(index + 1),
        }))}
        onChange={(value) => set({ variations: Number(value) })}
      />
      <Chip
        icon={SlidersHorizontal}
        aria-expanded={optionsOpen}
        aria-controls={optionsOpen ? optionsId : undefined}
        onClick={onOptions}
      >
        {optionsSet > 0 ? `Options · ${optionsSet}` : 'Options'}
      </Chip>
      <span className="composer-go">
        <Pill
          type="submit"
          variant="primary"
          meta={SongDraft.waitWords(draft)}
          disabled={draft.caption.trim() === '' || busy}
        >
          {draft.variations > 1 ? `Make ${draft.variations} songs` : 'Make a song'}
        </Pill>
      </span>
    </div>
  )
}

/**
 * The composer of a music model's songs. It opens on what its draft sets (a song in the list fills it by remounting
 * it), and keeps the draft after a song is asked, with the seed drawn again, so the next take is one press away.
 */
export const SongComposer = ({
  draft,
  models,
  captionRef,
  onDraft,
  onCompose,
  onSetDefault,
}: {
  draft: SongDraft
  models: ReadonlyArray<MusicModel>
  captionRef: RefObject<HTMLTextAreaElement | null>
  onDraft: (draft: SongDraft) => void
  onCompose: (body: Record<string, unknown>) => Promise<ComposerRefusal | undefined>
  /** Keep a parameter's default for `holder` on model `modelId`; a refusal, or null. */
  onSetDefault: (
    modelId: string,
    key: string,
    value: ParameterValue | null,
    holder: DefaultHolder,
  ) => Promise<string | null>
}) => {
  const titleId = useId()
  const captionId = useId()
  const optionsId = useId()
  const [modelId, setModelId] = useState(models[0]?.id ?? '')
  const model = models.find((candidate) => candidate.id === modelId) ?? models[0]
  const [lyricsOpen, setLyricsOpen] = useState(draft.lyrics !== '')
  const [optionsOpen, setOptionsOpen] = useState(
    draft.score !== '' || SongDraft.optionsSet(draft) > 0,
  )
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<ComposerRefusal | undefined>()
  const used =
    Array.from(draft.caption.trim()).length +
    (draft.instrumental ? 0 : Array.from(draft.lyrics.trim()).length)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!model || busy) return
    const request = SongDraft.request(draft, model)
    if (!request.ok) {
      setRefusal({ message: request.message })
      return
    }
    setBusy(true)
    const refused = await onCompose(request.body)
    setBusy(false)
    setRefusal(refused)
    if (!refused) onDraft({ ...draft, seed: '' })
  }
  return (
    <form className="composer song-composer" onSubmit={(event) => void submit(event)}>
      {draft.coverOf ? (
        <CoverLine
          of={draft.coverOf}
          onStop={() => onDraft({ ...draft, coverOf: null, score: '' })}
        />
      ) : null}
      <label className="visually-hidden" htmlFor={titleId}>
        Title
      </label>
      <input
        id={titleId}
        className="song-title-field"
        type="text"
        maxLength={SONG_TITLE_MAX}
        placeholder="Title (empty: the studio names it)"
        value={draft.title}
        onChange={(event) => onDraft({ ...draft, title: event.target.value })}
      />
      <label className="visually-hidden" htmlFor={captionId}>
        Description
      </label>
      <textarea
        id={captionId}
        ref={captionRef}
        className="composer-prompt"
        rows={1}
        placeholder={
          draft.coverOf
            ? 'Describe the new style: genre, voice, instruments'
            : 'Describe a song: its style, voice, instruments and mood'
        }
        value={draft.caption}
        aria-keyshortcuts="Control+Enter Meta+Enter"
        onKeyDown={runOnModifiedEnter}
        aria-describedby={refusal ? `${captionId}-refusal` : undefined}
        onChange={(event) => onDraft({ ...draft, caption: event.target.value })}
      />
      {lyricsOpen && !draft.instrumental ? (
        <LyricsEditor
          lyrics={draft.lyrics}
          used={used}
          onLyrics={(lyrics) => onDraft({ ...draft, lyrics })}
        />
      ) : null}
      {optionsOpen ? (
        <div id={optionsId}>
          <SongOptions
            draft={draft}
            models={models}
            modelId={model?.id ?? ''}
            onDraft={onDraft}
            onModel={setModelId}
            onSetDefault={(key, value, holder) => onSetDefault(model?.id ?? '', key, value, holder)}
          />
        </div>
      ) : null}
      {refusal ? (
        <output className="composer-refusal" id={`${captionId}-refusal`}>
          <span>{refusal.message}</span>
          {refusal.recovery}
        </output>
      ) : null}
      <ComposerBar
        draft={draft}
        maxSeconds={model?.maxSeconds ?? 0}
        lyricsOpen={lyricsOpen}
        optionsOpen={optionsOpen}
        optionsId={optionsId}
        busy={busy}
        onDraft={onDraft}
        onLyrics={() => setLyricsOpen((open) => !open)}
        onOptions={() => setOptionsOpen((open) => !open)}
      />
    </form>
  )
}
