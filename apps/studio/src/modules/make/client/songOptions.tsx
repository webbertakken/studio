// The options behind Make: Music's Options chip (information-architecture.md, Make: Music): the plan's tempo, key and
// metre, the seed, a score to write or follow, and, one disclosure further, the model's sampling; every one shows its
// default and is left to the model while empty.
import { FileMusic, RotateCcw } from 'lucide-react'
import { type ReactNode, useId } from 'react'
import { Chip } from '../../../design/controls'
import type { MusicModel } from '../../../shared/music/songs'
import {
  DIT_DEFAULTS,
  MUSIC_SAMPLERS,
  MUSIC_STAGES,
  type MusicStage,
  STAGE_SAMPLING_DEFAULTS,
} from '../../../shared/types/music'
import { FIELD_WORDS, SONG_KEYS, SongDraft, STAGE_WORDS, type StageDraft } from './songDraft'
import { metreWords } from './songRows'

const Field = ({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: (id: string) => ReactNode
}) => {
  const id = useId()
  return (
    <div className="song-field">
      <label htmlFor={id} className="type-label">
        {label}
        {hint ? <span className="quiet"> {hint}</span> : null}
      </label>
      {children(id)}
    </div>
  )
}

const NumberField = ({
  label,
  value,
  placeholder,
  step = 1,
  onChange,
}: {
  label: string
  value: string
  placeholder: string
  step?: number
  onChange: (value: string) => void
}) => (
  <Field label={label}>
    {(id) => (
      <input
        id={id}
        className="field song-number"
        type="number"
        inputMode="decimal"
        step={step}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    )}
  </Field>
)

const SamplingStage = ({
  stage,
  value,
  onChange,
}: {
  stage: MusicStage
  value: StageDraft
  onChange: (value: StageDraft) => void
}) => {
  const defaults = STAGE_SAMPLING_DEFAULTS[stage]
  const fields = ['temperature', 'topK', 'topP', 'penalty', 'window'] as const
  return (
    <fieldset className="song-stage">
      <legend className="type-label">{STAGE_WORDS[stage]}</legend>
      {fields.map((field) => (
        <NumberField
          key={field}
          label={FIELD_WORDS[field]}
          value={value[field]}
          placeholder={String(defaults[field])}
          step={field === 'topK' || field === 'window' ? 1 : 0.01}
          onChange={(typed) => onChange({ ...value, [field]: typed })}
        />
      ))}
    </fieldset>
  )
}

export const SongOptions = ({
  draft,
  models,
  modelId,
  onDraft,
  onModel,
}: {
  draft: SongDraft
  models: ReadonlyArray<MusicModel>
  modelId: string
  onDraft: (draft: SongDraft) => void
  onModel: (id: string) => void
}) => {
  const set = (change: Partial<SongDraft>) => onDraft({ ...draft, ...change })
  return (
    <div className="song-options">
      <div className="song-fields">
        <NumberField
          label="Tempo"
          value={draft.bpm}
          placeholder="Auto BPM"
          onChange={(bpm) => set({ bpm })}
        />
        <Field label="Key">
          {(id) => (
            <select
              id={id}
              className="field"
              value={draft.keyscale}
              onChange={(event) => set({ keyscale: event.target.value })}
            >
              <option value="">Auto</option>
              {SONG_KEYS.map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Metre">
          {(id) => (
            <select
              id={id}
              className="field"
              value={draft.timesignature}
              onChange={(event) => set({ timesignature: event.target.value })}
            >
              <option value="">Auto</option>
              {['2', '3', '4', '5', '6', '7'].map((beats) => (
                <option key={beats} value={beats}>
                  {metreWords(beats)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <NumberField
          label="Seed"
          value={draft.seed}
          placeholder="Random"
          onChange={(seed) => set({ seed })}
        />
        {models.length > 1 ? (
          <Field label="Model">
            {(id) => (
              <select
                id={id}
                className="field"
                value={modelId}
                onChange={(event) => onModel(event.target.value)}
              >
                {models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.displayName}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
      </div>
      <p className="song-check">
        <Chip
          icon={FileMusic}
          aria-pressed={draft.abc ? 'true' : 'false'}
          onClick={() => set({ abc: !draft.abc })}
        >
          Write a score first
        </Chip>
        <span className="quiet type-label">to read it, or to cover the song later</span>
      </p>
      <Field label="Follow a score" hint="ABC notation; its melody, tempo and key lead the song">
        {(id) => (
          <textarea
            id={id}
            className="song-text song-abc"
            rows={draft.score ? 5 : 2}
            placeholder={'X:1\nK:C\n…'}
            value={draft.score}
            onChange={(event) => set({ score: event.target.value })}
          />
        )}
      </Field>
      <details className="song-advanced">
        <summary className="type-label">Sampling</summary>
        <p className="quiet type-label">
          The defaults are the model&apos;s evaluated recipe. Lower music temperature plays safer;
          higher brings variety and mistakes.
        </p>
        <div className="song-stages">
          {MUSIC_STAGES.map((stage) => (
            <SamplingStage
              key={stage}
              stage={stage}
              value={draft.sampling[stage]}
              onChange={(value) => set({ sampling: { ...draft.sampling, [stage]: value } })}
            />
          ))}
          <fieldset className="song-stage">
            <legend className="type-label">Audio</legend>
            <Field label="sampler">
              {(id) => (
                <select
                  id={id}
                  className="field"
                  value={draft.sampler}
                  onChange={(event) =>
                    set({
                      sampler:
                        event.target.value === 'euler16'
                          ? 'euler16'
                          : event.target.value === 'ab3'
                            ? 'ab3'
                            : '',
                    })
                  }
                >
                  <option value="">{DIT_DEFAULTS.sampler} (default)</option>
                  {MUSIC_SAMPLERS.map((sampler) => (
                    <option key={sampler} value={sampler}>
                      {sampler}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <NumberField
              label="steps"
              value={draft.steps}
              placeholder={String(DIT_DEFAULTS.steps)}
              onChange={(steps) => set({ steps })}
            />
            <NumberField
              label="guidance"
              value={draft.cfgScale}
              placeholder={String(DIT_DEFAULTS.cfgScale)}
              step={0.1}
              onChange={(cfgScale) => set({ cfgScale })}
            />
          </fieldset>
        </div>
      </details>
      {SongDraft.optionsSet(draft) > 0 ? (
        <button
          type="button"
          className="text-link"
          onClick={() => onDraft(SongDraft.resetOptions(draft))}
        >
          <RotateCcw className="inline-icon" aria-hidden="true" />
          Back to the defaults
        </button>
      ) : null}
    </div>
  )
}
