/** Whether this person asked for less motion: films stand still, and nothing glides. */
export const wantsStillness = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches

/** How a part of the page comes into view. */
export const glide = (): ScrollBehavior => (wantsStillness() ? 'auto' : 'smooth')
