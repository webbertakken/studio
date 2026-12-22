import { bindings } from 'cf/config'
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

/**
 * Every setting in a `.dev.vars` file as a plain value; none without the file. Vite's Cloudflare plugin reads
 * that file for declared secrets only, which leaves out MODE and every optional key.
 */
export const localSettings = (file: string) => {
  if (!existsSync(file)) return {}
  return Object.fromEntries(
    Object.entries(parseEnv(readFileSync(file, 'utf8'))).map(([name, value]) => [
      name,
      bindings.text(value ?? ''),
    ]),
  )
}
