// Says that the page shows an earlier read because the studio could not be reached, and reads again while it says so
// (information-architecture.md, When the studio cannot be reached).
import { type AnyRouter, useMatches } from '@tanstack/react-router'
import { useEffect, useSyncExternalStore } from 'react'
import { useToast } from '../shell/toasts'
import { pageReads } from './session'
import { useBeat } from './useRefresh'

const BEHIND =
  'The studio could not be reached, so this page may be out of date. It tries again by itself.'

const readWhatIsBehind = (router: AnyRouter) =>
  router.invalidate({
    filter: ({ routeId }: { routeId: string }) => pageReads.behind().has(routeId),
  })

const Behind = () => {
  const notify = useToast()
  useBeat(readWhatIsBehind)
  useEffect(() => notify({ level: 'warning', message: BEHIND, stays: true }), [notify])
  return null
}

export const BehindNotice = () => {
  const behind = useSyncExternalStore(pageReads.subscribe, pageReads.behind)
  const isShown = useMatches({
    select: (matches) => matches.some(({ routeId }) => behind.has(routeId)),
  })
  return isShown ? <Behind /> : null
}
