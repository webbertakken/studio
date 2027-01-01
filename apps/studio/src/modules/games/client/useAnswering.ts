import { useRef, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import type { Answered, Item, ShownLine } from '../../../shared/games/gamesApi'
import { answerOf, askedAt } from './answering'
import type { GamesClient } from './gamesClient'
import { useNext } from './useNext'

/** An answer that was given here. */
type Given = {
  readonly index: number
  readonly item: string
  /** What stood there before it. */
  readonly before: boolean | null
  /** The word that the studio kept, once it heard it; null for one that it refused. */
  readonly word: Promise<string | null>
}

export type Walk = {
  readonly game: string
  readonly line: Pick<ShownLine, 'id' | 'asks'>
  readonly first: Item
  /** Which ones are gone through: those that wait, or those that were answered so. */
  readonly among: Answered
  readonly client: Pick<GamesClient, 'say' | 'takeBack' | 'fileUrl' | 'next'>
}

/** Going through what a game asks: an answer goes on at once and is heard meanwhile; one that was refused is brought
 *  back, with the reason. */
export const useAnswering = ({ game, line, first, among, client }: Walk) => {
  const [walked, setWalked] = useState<readonly Item[]>([first])
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<ReadonlyMap<string, boolean | null>>(new Map())
  const [given, setGiven] = useState<readonly Given[]>([])
  const [waited] = useState(line.asks?.waits ?? 0)
  const [says, setSays] = useState('')
  const [refusal, setRefusal] = useState<string>()
  /** All that is on its way to the studio, one behind the other. */
  const sending = useRef<Promise<unknown>>(Promise.resolve())
  /** Counts what was shown, so that one that comes late takes nobody away from where they are. */
  const shown = useRef(0)
  const item = walked[index] ?? first
  const standsAt = (one: Item) => {
    const here = answers.get(one.id)
    return here === undefined ? answerOf(one) : here
  }
  const stands = standsAt(item)
  const askNext = useNext(
    {
      // What was just answered is heard first, or it would come round again.
      ask: async (after) => {
        await sending.current
        return client.next({ game, line: line.id, item: after }, among)
      },
      picturesOf: (next) =>
        (askedAt(next)?.result.pictures ?? []).map(({ file }) => client.fileUrl(game, file)),
    },
    item.id,
  )

  const show = (to: number) => {
    shown.current += 1
    setIndex(to)
  }
  const goOn = async (isPassed: (one: Item) => boolean) => {
    const ahead = walked.findIndex((one, at) => at > index && !isPassed(one))
    if (ahead >= 0) return show(ahead)
    const from = shown.current
    const answer = await askNext()
    if (shown.current !== from) return undefined
    if (!answer.ok) return setRefusal(answer.error.error)
    const next = answer.value.item
    if (!next) return setSays(among === 'not' ? 'Nothing else waits.' : 'There is no other one.')
    setWalked([...walked, next])
    return show(walked.length)
  }

  const setAnswer = (one: string, yes: boolean | null) =>
    setAnswers((now) => new Map(now).set(one, yes))
  /** Sends one thing after the other, and brings the person back to an item whose word was refused. */
  const send = <Value>(
    call: () => Promise<ApiResult<Value>>,
    { at, item: one, otherwise }: { at: number; item: string; otherwise: boolean | null },
  ): Promise<Value | null> => {
    const sent = sending.current.then(call).then((result) => {
      if (result.ok) return result.value
      setAnswer(one, otherwise)
      setSays('')
      setRefusal(result.error.error)
      show(at)
      return null
    })
    sending.current = sent
    return sent
  }
  const say = (at: number, one: Item, yes: boolean, before: boolean | null) =>
    send(
      () =>
        client.say(
          { game, line: line.id, item: one.id },
          { kind: 'answer', stop: askedAt(one)?.result.stop ?? '', yes },
        ),
      { at, item: one.id, otherwise: before },
    ).then((heard) => heard?.word.id ?? null)

  const answer = (yes: boolean) => {
    const asked = askedAt(item)
    if (!asked) return
    setRefusal(undefined)
    if (stands !== yes) {
      const word = say(index, item, yes, stands)
      const one: Given = { index, item: item.id, before: stands, word }
      setGiven((all) => [...all, one])
      void word.then((id) => id ?? setGiven((all) => all.filter((each) => each !== one)))
      setAnswer(item.id, yes)
    }
    setSays(`${asked.asks[yes ? 'yes' : 'no']}: ${item.name}`)
    void goOn((one) => one.id === item.id || (among === 'not' && standsAt(one) !== null))
  }
  const undo = () => {
    const last = given.at(-1)
    const one = last && walked[last.index]
    if (!last || !one) return
    setGiven(given.slice(0, -1))
    setRefusal(undefined)
    setAnswer(last.item, last.before)
    setSays(`Taken back: ${one.name}`)
    show(last.index)
    if (last.before !== null) void say(last.index, one, last.before, standsAt(one))
    else
      void last.word.then(
        (word) =>
          word &&
          send(() => client.takeBack(game, word), {
            at: last.index,
            item: last.item,
            otherwise: standsAt(one),
          }),
      )
  }

  const answeredHere = new Set(
    walked.filter((one) => answerOf(one) === null && standsAt(one) !== null).map(({ id }) => id),
  )
  return {
    item,
    stands,
    says,
    refusal,
    left: Math.max(0, waited - answeredHere.size),
    answer,
    undo: given.length === 0 ? undefined : undo,
    back: index === 0 ? undefined : () => show(index - 1),
    goOn: () => void goOn(() => false),
    /** Waits until all was heard; whether nothing was refused since. */
    isHeard: async (): Promise<boolean> => {
      const from = shown.current
      await sending.current
      return shown.current === from
    },
  }
}
