/**
 * Which of Make's modes can run on this studio (information-architecture.md, Make): the role defaults,
 * the registry's enabled models by kind and the provider keys decide; the page shows the ready modes
 * and names the others as needing setup.
 */
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { createGraphicsDatabase } from '../../../../server/db/graphicsClient'
import { studioModels } from '../../../../server/db/graphicsSchema'
import { providerKeyStatus } from '../../../../shared/providers/providerKeys'
import { MakeModes } from '../../../../shared/types/playground'
import type { PlaygroundApp } from './types'

const enabledModelKinds = async (database: D1Database): Promise<ReadonlySet<string>> => {
  const rows = await createGraphicsDatabase(database)
    .selectDistinct({ kind: studioModels.kind })
    .from(studioModels)
    .where(eq(studioModels.enabled, 1))
    .all()
  return new Set(rows.map((row) => row.kind))
}

export const modeRoutes = new Hono<PlaygroundApp>().get('/modes', async (c) => {
  const [roleDefaults, kinds] = await Promise.all([
    c.get('runRoleDeps').roles.defaults(),
    enabledModelKinds(c.env.STUDIO_DB),
  ])
  const keys = providerKeyStatus(c.env)
  const configured = (secret: string) => keys.some((key) => key.secret === secret && key.configured)
  return c.json(
    MakeModes.of({
      roleDefaults,
      enabledModelKinds: kinds,
      elevenLabsKey: configured('ELEVENLABS_API_KEY'),
      apiframeKey: configured('APIFRAME_API_KEY'),
    }),
  )
})
