/**
 * An idea's text on its card (docs/specs/015-studio/brainstorming.md, Ideas and pictures): whole
 * sentences only, as many as fit, never fewer than the first. The card's box is fixed; a hidden copy
 * of it measures each candidate, so the card itself never moves while its text is chosen.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

/** A text's sentences: each ends at `.`, `!` or `?` followed by a space or the end. */
export const sentencesOf = (text: string): string[] =>
  text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => sentence.length > 0)

/** The most sentences, from the first, that `fits` accepts; never fewer than the first. */
export const fittedText = (
  sentences: ReadonlyArray<string>,
  fits: (text: string) => boolean,
): string => {
  for (let count = sentences.length; count > 1; count -= 1) {
    const text = sentences.slice(0, count).join(' ')
    if (fits(text)) return text
  }
  return sentences[0] ?? ''
}

/** Whether `text` fits the element's box, measured on a hidden copy beside it. */
const fitsIn = (element: HTMLElement, text: string): boolean => {
  const probe = element.ownerDocument.createElement(element.tagName)
  probe.className = element.className
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = `position:absolute;visibility:hidden;display:block;-webkit-line-clamp:none;width:${element.clientWidth}px`
  probe.textContent = text
  element.insertAdjacentElement('afterend', probe)
  const fits = probe.scrollHeight <= probe.clientHeight
  probe.remove()
  return fits
}

/**
 * The whole sentences of `text` that fit the element `ref` points at, chosen before the first paint
 * and again whenever its width changes; `rest` is what was left out, for a screen reader.
 */
export function useWholeSentences<E extends HTMLElement>(text: string) {
  const ref = useRef<E>(null)
  const sentences = useMemo(() => sentencesOf(text), [text])
  const [shown, setShown] = useState(() => sentences.join(' '))
  useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return undefined
    const fit = () => setShown(fittedText(sentences, (candidate) => fitsIn(element, candidate)))
    fit()
    if (typeof ResizeObserver === 'undefined') return undefined
    let width = element.clientWidth
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return
      width = element.clientWidth
      fit()
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [sentences])
  const whole = sentences.join(' ')
  return { ref, shown, rest: whole.slice(shown.length).trim() }
}
