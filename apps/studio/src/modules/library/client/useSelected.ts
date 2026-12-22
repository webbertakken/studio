import { useEffect, useState } from 'react'
import type { ApiResult } from '../../../client/api'
import type { LibraryItem } from '../../../shared/library'

/** The selected asset: from the ones at hand, else read by its id (a link to one further down). */
export const useSelected = (
  selected: string | undefined,
  items: ReadonlyArray<LibraryItem>,
  api: { readonly item: (id: string) => Promise<ApiResult<LibraryItem>> },
): LibraryItem | undefined => {
  const shown = items.find((each) => each.id === selected)
  const [read, setRead] = useState<LibraryItem | undefined>()
  useEffect(() => {
    if (!selected || shown) return undefined
    let current = true
    const readSelected = async () => {
      const result = await api.item(selected)
      if (current) setRead(result.ok ? result.value : undefined)
    }
    void readSelected()
    return () => {
      current = false
    }
  }, [selected, shown, api])
  return shown ?? (read?.id === selected ? read : undefined)
}
