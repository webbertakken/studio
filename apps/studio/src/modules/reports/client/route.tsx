import { createRoute, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect } from 'react'
import { studioRoute } from '../../../client/studioRoute'
import { useRefresh } from '../../../client/useRefresh'
import { MyReports } from './MyReports'
import { sentHere } from './reporting'
import { reportsClient } from './reportsClient'

/** An answer takes hours; whoever watches the page sees it within this. */
const LOOK_AGAIN_MS = 30_000

const loadReports = async () => {
  const answer = await reportsClient.all()
  if (!answer.ok) throw new Error(answer.error.error)
  return answer.value
}

export const reportsRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/reports',
  staticData: { title: 'My reports' },
  loader: loadReports,
  component: function ReportsRoute() {
    const router = useRouter()
    const sent = sentHere.use()
    const again = useCallback(() => void router.invalidate(), [router])
    useRefresh(LOOK_AGAIN_MS)
    // One that was sent from this very page stands in the list at once.
    useEffect(() => {
      if (sent > 0) again()
    }, [sent, again])
    return (
      <MyReports seen={reportsRoute.useLoaderData()} client={reportsClient} onChanged={again} />
    )
  },
})
