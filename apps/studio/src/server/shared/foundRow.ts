import type { Context } from 'hono'

/** A row a route read by id: the row, or the answer to send instead. */
export type FoundRow<R> =
  | { readonly row: R; readonly refusal?: undefined }
  | { readonly refusal: Response }

/** The row a route read by id, or `404` with `missing`; every member may work on every project. */
export function foundRow<R>(c: Context, row: R | null | undefined, missing: string): FoundRow<R> {
  if (!row) return { refusal: c.json({ error: missing }, 404) }
  return { row }
}
