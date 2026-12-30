import { createRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { z } from 'zod'
import { SettingsNav } from '../../../../client/screens/SettingsNav'
import { studioRoute } from '../../../../client/studioRoute'
import { Benchmarks, type BenchmarksPlace } from './Benchmarks'
import { chooseJudge, loadBenchmark, readCases } from './benchmarksApi'

/** The page of the benchmark; its address names the number whose cases are open, so that a link opens what was seen. */

const named = z.string().max(64).optional().catch(undefined)

const searchOf = ({ subject, opened }: BenchmarksPlace) => ({
  ...(subject === 'music' ? { for: subject } : {}),
  ...opened,
})

export const benchmarksRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/models/benchmarks',
  staticData: { title: 'Benchmarks' },
  validateSearch: z.object({
    for: z.literal('music').optional().catch(undefined),
    test: named,
    judge: named,
  }),
  loader: loadBenchmark,
  component: function BenchmarksRoute() {
    const navigate = useNavigate()
    const router = useRouter()
    const { for: subject = 'sound', test, judge } = benchmarksRoute.useSearch()
    const opened = test === undefined || judge === undefined ? null : { test, judge }
    return (
      <>
        <SettingsNav />
        <Benchmarks
          {...benchmarksRoute.useLoaderData()}
          place={{ subject, opened }}
          onMove={(place) =>
            void navigate({
              to: '/models/benchmarks',
              search: searchOf(place),
              resetScroll: false,
            })
          }
          readCases={readCases}
          chooseJudge={chooseJudge}
          onChosen={() => router.invalidate()}
        />
      </>
    )
  },
})
