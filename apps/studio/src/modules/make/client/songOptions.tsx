// The options behind Make: Music's Options chip (information-architecture.md, Make: Music): the plan's tempo, key and
// metre, the seed, a score to follow, the model's basic parameters, and, one disclosure further, its advanced ones
// (models-and-profiles.md, "Parameters"); every one shows its default and is left to the model while empty.
import { RotateCcw } from 'lucide-react'
import { type ReactNode, useId } from 'react'
import type { MusicModel } from '../../../shared/music/songs'
import { ParameterControls, type SetParameterDefault } from './parameterControls'
import { SONG_KEYS, SongDraft } from './songDraft'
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

export const SongOptions = ({
  draft,
  models,
  modelId,
  onDraft,
  onModel,
  onSetDefault,
}: {
  draft: SongDraft
  models: ReadonlyArray<MusicModel>
  modelId: string
  onDraft: (draft: SongDraft) => void
  onModel: (id: string) => void
  onSetDefault: SetParameterDefault
}) => {
  const set = (change: Partial<SongDraft>) => onDraft({ ...draft, ...change })
  const parameters = models.find((model) => model.id === modelId)?.parameters ?? []
  const advanced = parameters.filter((entry) => entry.parameter.level === 'advanced')
  const advancedSet = advanced.filter(
    (entry) => (draft.parameters[entry.parameter.key] ?? '').trim() !== '',
  ).length
  const controls = (level: 'basic' | 'advanced') => (
    <ParameterControls
      parameters={parameters}
      level={level}
      values={draft.parameters}
      onValues={(values) => set({ parameters: values })}
      onSetDefault={onSetDefault}
    />
  )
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
      {controls('basic')}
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
      {advanced.length > 0 ? (
        <details className="song-advanced" open={advancedSet > 0 ? true : undefined}>
          <summary className="type-label">
            {advancedSet > 0 ? `Model settings · ${advancedSet}` : 'Model settings'}
          </summary>
          <p className="quiet type-label">
            How the model runs. Each default is the model&apos;s own until the team sets another; an
            empty field keeps the default.
          </p>
          {controls('advanced')}
        </details>
      ) : null}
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
