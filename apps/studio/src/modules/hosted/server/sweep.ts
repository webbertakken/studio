/**
 * The cron's sweep of hosted calls (docs/specs/015-studio/hosted-models.md, "Polling"): advance
 * every call still submitted, so a result lands before its provider address expires even when no
 * one has the editor open. A failing sweep is logged and never stops the rest of the cron.
 */

import { telemetry } from '../../../shared/telemetry'
import type { HostedGateway } from './gateway'

export const runHostedSweep = async (gateway: () => HostedGateway): Promise<void> => {
  try {
    await gateway().sweep()
  } catch (error) {
    telemetry.transient('hosted', 'hosted sweep failed', { error })
  }
}
