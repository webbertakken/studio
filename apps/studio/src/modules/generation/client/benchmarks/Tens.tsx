import type { Mark } from '../../../../shared/listening/benchmarkReading'

const placeOf = ({ low, high }: Pick<Mark, 'low' | 'high'>, at: number) =>
  at < low ? 'in' : at < high ? 'maybe' : 'out'

/** Ten dots: full for what is certain, half for what may be, and only outlines for what may be luck. The words beside it say the same. */
export const Tens = ({ mark }: { readonly mark: Pick<Mark, 'low' | 'high' | 'sure'> }) => (
  <span className="tens" data-sure={mark.sure} aria-hidden="true">
    {Array.from({ length: 10 }, (_, at) => (
      <span key={at} data-is={placeOf(mark, at)} />
    ))}
  </span>
)
