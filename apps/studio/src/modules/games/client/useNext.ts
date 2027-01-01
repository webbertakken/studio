import { useEffect, useRef } from 'react'
import type { ApiResult } from '../../../client/api'
import type { Item } from '../../../shared/games/gamesApi'

type Answer = ApiResult<{ readonly item: Item | null }>

type Going = {
  readonly ask: (after: string) => Promise<Answer>
  /** The pictures of an item, by their addresses. */
  readonly picturesOf: (item: Item) => readonly string[]
}

/** The one after this, asked for while this one is looked at, with its pictures on their way. */
export const useNext = ({ ask, picturesOf }: Going, item: string) => {
  const asked = useRef<{ readonly item: string; readonly answer: Promise<Answer> } | null>(null)
  const fetchPictures = (found: Answer): void => {
    const next = found.ok ? found.value.item : null
    for (const url of next ? picturesOf(next) : []) new Image().src = url
  }
  const askOnce = () => {
    if (asked.current?.item !== item) {
      const answer = ask(item)
      asked.current = { item, answer }
      void answer.then(fetchPictures)
    }
    return asked.current.answer
  }
  useEffect(() => void askOnce())
  return async () => {
    const answer = await askOnce()
    // One that failed is asked for anew at the next press.
    if (!answer.ok) asked.current = null
    return answer
  }
}
