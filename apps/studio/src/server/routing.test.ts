// Rules: public-api.md (Shape); DECISIONS.md, the split (the frozen worker wire).
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { unstable_readConfig } from 'wrangler'
import { WORKER_WIRE_BASE } from '../shared/apiPaths'

const config = unstable_readConfig({ config: resolve(import.meta.dirname, '../../wrangler.jsonc') })

describe('the deployment routing', () => {
  it('hands the public API and the worker wire to the Worker before the app files', () => {
    const first = config.assets?.run_worker_first
    expect(first).toEqual(expect.arrayContaining(['/api/*', `${WORKER_WIRE_BASE}/*`]))
  })
})
