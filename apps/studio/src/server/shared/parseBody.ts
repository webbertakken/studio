import { z } from 'zod'
import { refuse } from '../errors'

/** A request's JSON read by `schema`, or a 400 that names every fault. */
export const parseBody = async <Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<z.infer<Schema>> => {
  const parsed = schema.safeParse(await request.json().catch(() => undefined))
  if (parsed.success) return parsed.data
  return refuse(400, 'bad_request', z.prettifyError(parsed.error))
}
