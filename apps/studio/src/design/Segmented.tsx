const numberWords = new Intl.NumberFormat('en-GB')

/** One choice of a few, as radios in a pill well (DESIGN.md, Components). */
export const Segmented = <Id extends string | undefined>({
  label,
  name,
  options,
  chosen,
  onChoose,
}: {
  label: string
  name: string
  options: ReadonlyArray<{ readonly id: Id; readonly label: string; readonly count?: number }>
  chosen: Id
  onChoose: (id: Id) => void
}) => (
  <div className="segmented" role="radiogroup" aria-label={label}>
    {options.map((option) => (
      <label key={option.label} className="segment">
        <input
          type="radio"
          name={name}
          value={option.id ?? ''}
          checked={chosen === option.id}
          onChange={() => onChoose(option.id)}
        />
        <span>
          {option.label}
          {option.count === undefined ? null : (
            <>
              {' '}
              <span className="quiet tabular segment-count">
                {numberWords.format(option.count)}
              </span>
            </>
          )}
        </span>
      </label>
    ))}
  </div>
)
