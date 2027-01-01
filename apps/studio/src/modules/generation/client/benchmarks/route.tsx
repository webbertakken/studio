import { createRoute, redirect, useNavigate, useRouter } from '@tanstack/react-router'
import { z } from 'zod'
import { studioRoute } from '../../../../client/studioRoute'
import { useRefresh } from '../../../../client/useRefresh'
import { Segmented } from '../../../../design/Segmented'
import { BENCH_ID_PATTERN, BENCH_MODES } from '../../../../shared/types/bench'
import { Benchmarks, type BenchmarksPlace } from './Benchmarks'
import { chooseJudge, loadBenchmark, readCases } from './benchmarksApi'
import { Pictures } from './pictures/Pictures'
import { loadComparison, type PicturesPlace, putToWork, say } from './pictures/picturesApi'
import './benchmarks.css'

/**
 * The page of the benchmarks. Its address names what stands open, so that a link opens what was seen: two models of
 * pictures and a case, or the number of a judge.
 */

const named = z.string().max(64).optional().catch(undefined)
const slug = z.string().regex(BENCH_ID_PATTERN).optional().catch(undefined)

const benchmarksSearch = z.object({
  for: z.enum(['sound', 'music']).optional().catch(undefined),
  test: named,
  judge: named,
  bench: z.enum(BENCH_MODES).optional().catch(undefined),
  ref: slug,
  other: slug,
  case: slug,
})
type Search = z.infer<typeof benchmarksSearch>

const KINDS = [
  { id: 'pictures', label: 'Pictures' },
  { id: 'sound', label: 'Sounds' },
  { id: 'music', label: 'Songs' },
] as const

const picturesOf = ({ bench, ref, other, case: caseId }: Search): PicturesPlace => ({
  mode: bench ?? 'removal',
  reference: ref ?? null,
  other: other ?? null,
  caseId: caseId ?? null,
})

const searchOfPictures = ({ mode, reference, other, caseId }: PicturesPlace): Search => ({
  ...(mode === 'removal' ? {} : { bench: mode }),
  ...(reference === null ? {} : { ref: reference }),
  ...(other === null ? {} : { other }),
  ...(caseId === null ? {} : { case: caseId }),
})

const searchOfJudges = ({ subject, opened }: BenchmarksPlace): Search => ({
  for: subject,
  ...opened,
})

/** How often the pictures are read again, as results land while a benchmark runs. */
const PICTURES_BEAT_MS = 30_000

const PicturesPage = ({ shown }: { shown: Awaited<ReturnType<typeof loadComparison>> }) => {
  const navigate = useNavigate()
  const router = useRouter()
  useRefresh(PICTURES_BEAT_MS)
  return (
    <Pictures
      shown={shown}
      place={picturesOf(benchmarksRoute.useSearch())}
      onMove={(place) =>
        navigate({ to: '/benchmarks', search: searchOfPictures(place), resetScroll: false })
      }
      linkTo={(place) =>
        new URL(
          router.buildLocation({ to: '/benchmarks', search: searchOfPictures(place) }).href,
          location.origin,
        ).href
      }
      work={{ putToWork, onGiven: () => router.invalidate({ sync: true }) }}
      judging={{ say, onSaid: () => router.invalidate({ sync: true }) }}
    />
  )
}

export const benchmarksRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/benchmarks',
  staticData: { title: 'Benchmarks' },
  validateSearch: benchmarksSearch,
  beforeLoad: ({ search }) => {
    // Links from when there were judges alone named no subject for the sounds.
    if (search.for === undefined && search.test !== undefined)
      throw redirect({ to: '/benchmarks', search: { ...search, for: 'sound' }, replace: true })
  },
  loaderDeps: ({ search: { for: subject, bench, ref, other } }) => ({ subject, bench, ref, other }),
  loader: async ({ deps: { subject, ...search } }) =>
    subject === undefined
      ? { kind: 'pictures' as const, shown: await loadComparison(picturesOf(search)) }
      : { kind: 'judges' as const, subject, loaded: await loadBenchmark() },
  component: function BenchmarksRoute() {
    const navigate = useNavigate()
    const router = useRouter()
    const { test, judge } = benchmarksRoute.useSearch()
    const data = benchmarksRoute.useLoaderData()
    const opened = test === undefined || judge === undefined ? null : { test, judge }
    return (
      <div className="benchmarks-page">
        <Segmented
          label="What was measured"
          name="benchmark-kind"
          options={KINDS}
          chosen={data.kind === 'pictures' ? 'pictures' : data.subject}
          onChoose={(kind) =>
            void navigate({
              to: '/benchmarks',
              search: kind === 'pictures' ? {} : { for: kind },
            })
          }
        />
        {data.kind === 'pictures' ? (
          <PicturesPage shown={data.shown} />
        ) : (
          <Benchmarks
            {...data.loaded}
            place={{ subject: data.subject, opened }}
            onMove={(place) =>
              void navigate({
                to: '/benchmarks',
                search: searchOfJudges(place),
                resetScroll: false,
              })
            }
            readCases={readCases}
            chooseJudge={chooseJudge}
            onChosen={() => router.invalidate()}
          />
        )}
      </div>
    )
  },
})

/** Links to the benchmark of the judges from when it stood under Models. */
export const benchmarksLinkRoute = createRoute({
  getParentRoute: () => studioRoute,
  path: '/models/benchmarks',
  validateSearch: benchmarksSearch,
  beforeLoad: ({ search }) => {
    throw redirect({
      to: '/benchmarks',
      search: { ...search, for: search.for ?? 'sound' },
      replace: true,
    })
  },
})
