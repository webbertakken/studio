// Rules: architecture.md, Environment: development reads .dev.vars; production never does.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { configFor, worker } from '../cloudflare.config.ts'
import { localSettings } from './localSettings.ts'

let folder: string
let file: string

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'studio-settings-'))
  file = join(folder, '.dev.vars')
  writeFileSync(file, 'MODE=development\n# a note\nBFL_API_KEY=local-key\n')
})

afterEach(() => rmSync(folder, { recursive: true }))

describe('localSettings', () => {
  it('reads every key of the file as a plain value', () => {
    expect(localSettings(file)).toEqual({
      MODE: { type: 'text', value: 'development' },
      BFL_API_KEY: { type: 'text', value: 'local-key' },
    })
  })

  it('is empty without the file', () => {
    expect(localSettings(join(folder, 'missing'))).toEqual({})
  })
})

describe('the Worker configuration', () => {
  it('takes the local settings over its own in development', () => {
    const { env } = configFor('development', file).worker
    const { RUNA_RELAY: _, REFLEX_PROJECT: __, ...own } = worker.env
    expect(env).toEqual({ ...own, ...localSettings(file) })
  })

  it('tells Runa of nothing in development, so that its words are fixed ones', () => {
    expect(configFor('development', file).worker.env).not.toHaveProperty('RUNA_RELAY')
    expect(configFor('development', file).worker.env).not.toHaveProperty('REFLEX_PROJECT')
  })

  it('reaches Runa’s relay, a Worker of the same account, by its public address', () => {
    expect(worker.env.RUNA_RELAY.value).toMatch(/^https:\/\/[^/]+\.workers\.dev\//u)
    expect(worker.compatibilityFlags).toContain('global_fetch_strictly_public')
  })

  it.each(['production', undefined])('ignores the local settings in mode %s', (mode) => {
    expect(configFor(mode, file).worker).toBe(worker)
  })
})
