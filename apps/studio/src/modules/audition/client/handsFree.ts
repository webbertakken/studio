import type { MouseEvent } from 'react'

/** A mouse press leaves the keyboard where it was: the next `Enter` settles the moment, not the button just clicked. */
export const handsFree = {
  onMouseDown: (event: MouseEvent) => event.preventDefault(),
} as const
