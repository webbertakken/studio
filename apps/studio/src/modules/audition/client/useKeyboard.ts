import { useEffect } from 'react'
import { type Command, Keys } from './keys'

/** Where a press of a key belongs to what is under it, and not to the board. */
const isTaken = ({ target }: KeyboardEvent): boolean =>
  document.querySelector('dialog[open]') !== null ||
  (target instanceof HTMLElement &&
    (target.closest('textarea, select, [contenteditable]') !== null ||
      (target instanceof HTMLInputElement && target.type !== 'range')))

/** The keys of the open tab: a place of its board, or a command. */
export const useKeyboard = (
  onPlace: (place: number) => void,
  onCommand: (command: Command) => void,
) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTaken(event)) return
      const asked = Keys.read(event)
      if (asked === null) return
      // Enter and Space press the button that a person walked to by keyboard.
      const isOnButton =
        event.target instanceof HTMLElement && event.target.closest('button, a, summary') !== null
      if (isOnButton && (event.code === 'Enter' || event.code === 'Space')) return
      event.preventDefault()
      if (event.repeat) return
      if (typeof asked === 'number') onPlace(asked)
      else onCommand(asked)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onPlace, onCommand])
}
