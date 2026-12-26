const BAR = 3
const GAP = 1.5
const HEIGHT = 32
const LEAST_BAR = 2

/** The outline of a sound, 0 to 1 a step: how loud it is as it goes. */
export const Outline = ({ shape }: { readonly shape: readonly number[] }) => (
  <svg
    className="aud-outline"
    viewBox={`0 0 ${Math.max(1, shape.length * (BAR + GAP) - GAP)} ${HEIGHT}`}
    preserveAspectRatio="none"
    aria-hidden
  >
    {shape.map((size, index) => {
      const height = Math.max(LEAST_BAR, size * HEIGHT)
      return (
        <rect
          key={index}
          x={index * (BAR + GAP)}
          y={(HEIGHT - height) / 2}
          width={BAR}
          height={height}
          rx={1.5}
        />
      )
    })}
  </svg>
)
