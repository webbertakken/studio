// The works of a burst under the open one (information-architecture.md, Explore): a strip that keeps the open one in
// sight.
import { Link } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import type { LibraryBurst } from '../../../shared/libraryBursts'
import { FacePicture } from './assets'
import type { ExploreFilter } from './exploreApi'

export const BurstStrip = ({
  burst,
  filter,
  current,
}: {
  burst: LibraryBurst
  filter: ExploreFilter
  current: string
}) => {
  const strip = useRef<HTMLOListElement>(null)
  const place = burst.members.findIndex((member) => member.id === current)
  useEffect(() => {
    const list = strip.current
    const open = list?.children[place]
    if (!list || !(open instanceof HTMLElement)) return
    list.scrollLeft = open.offsetLeft - (list.clientWidth - open.offsetWidth) / 2
  }, [place])
  return (
    <ol
      className="burst-strip"
      ref={strip}
      aria-label={`${burst.members.length} works made together`}
    >
      {burst.members.map((member, index) => (
        <li key={member.id}>
          <Link
            className="burst-work"
            to="/explore"
            search={{ ...filter, item: member.id }}
            preload={false}
            resetScroll={false}
            replace
            aria-label={`Work ${index + 1} of ${burst.members.length}`}
            aria-current={member.id === current ? 'true' : undefined}
          >
            {member.face ? (
              <FacePicture
                item={{ ...member, kind: burst.lead.kind }}
                face={member.face}
                width={56}
                height={56}
              />
            ) : (
              <span aria-hidden="true">{index + 1}</span>
            )}
          </Link>
        </li>
      ))}
    </ol>
  )
}
