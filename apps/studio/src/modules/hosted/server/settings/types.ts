import type { StudioAuthEnv } from '../../../../server/auth'
import type { StudioAuthContext } from '../../../../server/auth'
import type { HostedEnv } from '../clients'
import type { HostedRepository } from '../repository'

type SettingsEnv = StudioAuthEnv &
  HostedEnv & {
    STUDIO_DB: D1Database
    ELEVENLABS_API_KEY?: string
    APIFRAME_API_KEY?: string
  }

export type SettingsApp = {
  Bindings: SettingsEnv
  Variables: StudioAuthContext['Variables'] & {
    hostedRepository: HostedRepository
    /** The providers whose key is a secret of this environment. */
    configuredProviders: ReadonlySet<string>
    now: () => string
  }
}
