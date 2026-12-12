/**
 * The studio client library: one path to the studio for `yarn studio` and the lab scripts.
 */

import { Text } from '../../src/shared/kernel'
import { AgentSession } from './agentSession'
import { StudioClient } from './studioClient'
import { TokenFile } from './tokenFile'

export { storedFrom } from './agentSession'
export { deviceLogin } from './deviceLogin'
export { readAnswer, StudioError, type StudioErrorKind } from './errors'
export { StudioClient } from './studioClient'
export { TokenFile, type StoredAgentToken } from './tokenFile'

/** The production studio. */
const DEFAULT_STUDIO_URL = 'https://studio.takken.io'

/** The studio to talk to: `--studio`, else `STUDIO_URL`, else production. */
export const studioUrl = (flag?: string | null): string =>
  (Text.nonEmpty(flag) ?? Text.nonEmpty(process.env.STUDIO_URL) ?? DEFAULT_STUDIO_URL).replace(
    /\/+$/,
    '',
  )

/** A client acting as the signed-in agent (the token file), on `studio`. */
export const agentClient = (
  studio: string = studioUrl(),
  file: TokenFile = new TokenFile(),
  fetchImpl: typeof fetch = fetch,
): StudioClient =>
  new StudioClient(studio, new AgentSession({ studio, file, fetchImpl }), fetchImpl)
