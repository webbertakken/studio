// A press that asks the studio for something (information-architecture.md, What a press does): asked once, `busy`
// while it is on its way, and a refusal in words until a press works.
import { useRef, useState } from 'react'
import type { ApiResult } from './api'

const plainWords = (result: ApiResult<unknown>): string | undefined =>
  result.ok ? undefined : result.error.error

export const useSettle = (
  /** Reads again what the press changed. */
  onChanged: () => Promise<void>,
  /** The words for a refusal, where the studio's own do not say what to do instead. */
  wordsOf: (result: ApiResult<unknown>) => string | undefined = plainWords,
) => {
  const [refusal, setRefusal] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  /** Whether it worked; a press while another is on its way asks for nothing. */
  const settle = async <Value>(
    call: () => Promise<ApiResult<Value>>,
    then?: (value: Value) => void,
  ): Promise<boolean> => {
    if (running.current) return false
    running.current = true
    setBusy(true)
    const result = await call()
    running.current = false
    setBusy(false)
    setRefusal(wordsOf(result))
    if (!result.ok) return false
    then?.(result.value)
    await onChanged()
    return true
  }
  return { refusal, busy, settle }
}
