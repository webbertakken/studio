// Warm on arrival (brainstorming.md, Speed): opening Brainstorm, or coming back to its tab, asks the
// workers to load the picture model while the member types.
import { useEffect } from 'react'
import { telemetry } from '../../../shared/telemetry'
import type { BrainstormApi } from './brainstormApi'

export const useWarmPictures = (api: Pick<BrainstormApi, 'warm'>): void => {
  useEffect(() => {
    const warm = () => {
      if (document.visibilityState !== 'visible') return
      api.warm().then(
        (queued) => telemetry.trace('brainstorm', 'warm-up asked', { queued }),
        (error: unknown) => telemetry.transient('brainstorm', 'warm-up refused', { error }),
      )
    }
    warm()
    document.addEventListener('visibilitychange', warm)
    return () => document.removeEventListener('visibilitychange', warm)
  }, [api])
}
