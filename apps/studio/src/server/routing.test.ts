// Rules: public-api.md (Shape); DECISIONS.md, the split (the frozen worker wire).
import { describe, expect, it } from 'vitest'
import { worker } from '../../cloudflare.config.ts'
import { JWKS_PATH, WORKER_WIRE_BASE } from '../shared/apiPaths'

describe('the deployment routing', () => {
  it('hands the public API, the worker wire and the JWKS to the Worker before the app files', () => {
    const first = worker.assets.runWorkerFirst
    expect(first).toEqual(expect.arrayContaining(['/api/*', `${WORKER_WIRE_BASE}/*`, JWKS_PATH]))
  })
})
