import { useCallback, useState } from 'react'
import type { LibraryItem } from '../../../shared/library'

/** Items changed since their page was read (a 3D model that got its picture), so a page shows them without a new read. */
export const useRenewed = () => {
  const [renewed, setRenewed] = useState<ReadonlyMap<string, LibraryItem>>(new Map())
  const renew = useCallback(
    (item: LibraryItem) => setRenewed((known) => new Map(known).set(item.id, item)),
    [],
  )
  const current = useCallback((item: LibraryItem) => renewed.get(item.id) ?? item, [renewed])
  return { current, renew }
}
