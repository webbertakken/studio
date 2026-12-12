/**
 * The studio settings API (docs/specs/015-studio/hosted-models.md, "Settings"):
 * every studio member reads the hosted providers' spend and caps; only admins change a cap, and
 * every change is logged with who, before and after.
 */

import { Hono } from 'hono'
import { requireStudioAdmin } from '../../../../server/auth/adminAccess'
import {
  HOSTED_PROVIDER_LABELS,
  HOSTED_PROVIDERS,
  isHostedProvider,
  monthOf,
  parseCapEur,
  type HostedProvider,
} from '../../../../shared/hosted/providers'
import {
  hostedCallView,
  HOSTED_RECENT_CALLS,
  type HostedProviderAnswer,
  type HostedProviderView,
  type HostedProvidersAnswer,
} from '../../../../shared/hosted/views'
import { bodyFields } from '../../../../shared/kernel'
import {
  providerKeyStatus,
  type ProviderKeysAnswer,
} from '../../../../shared/providers/providerKeys'
import { telemetry } from '../../../../shared/telemetry'
import type { HostedRepository } from '../repository'
import type { SettingsApp } from './types'

const SCOPE = 'hosted'

const providerView = async (
  repository: HostedRepository,
  provider: HostedProvider,
  month: string,
  configured: ReadonlySet<string>,
): Promise<HostedProviderView> => {
  const [cap, spend, recent] = await Promise.all([
    repository.cap(provider),
    repository.spend(provider, month),
    repository.recent(provider, HOSTED_RECENT_CALLS),
  ])
  if (!cap) throw new Error(`no cap row for ${provider}: migration 0047 has not run`)
  return {
    provider,
    label: HOSTED_PROVIDER_LABELS[provider],
    configured: configured.has(provider),
    capCents: cap.capCents,
    capUpdatedBy: cap.updatedBy,
    capUpdatedAt: cap.updatedAt,
    ...spend,
    recent: recent.map(hostedCallView),
  }
}

export const settingsRoutes = new Hono<SettingsApp>()
  // Which provider keys this studio has (studio-platform.md#provider-keys): names only.
  .get('/providers/keys', (c) =>
    c.json({ keys: providerKeyStatus(c.env) } satisfies ProviderKeysAnswer),
  )
  .get('/hosted/providers', async (c) => {
    const month = monthOf(c.get('now')())
    const providers = await Promise.all(
      HOSTED_PROVIDERS.map((provider) =>
        providerView(c.get('hostedRepository'), provider, month, c.get('configuredProviders')),
      ),
    )
    return c.json({ month, providers } satisfies HostedProvidersAnswer)
  })

  .put('/hosted/providers/:provider/cap', requireStudioAdmin, async (c) => {
    const provider = c.req.param('provider')
    const by = c.get('uid')
    const reject = (reason: string) => {
      telemetry.trace(SCOPE, 'hosted cap rejected', { provider, reason, by })
      return c.json({ error: reason }, 400)
    }
    if (!isHostedProvider(provider)) return reject(`unknown provider "${provider}"`)
    const { capEur } = await bodyFields(c.req)
    const parsed = parseCapEur(capEur)
    if (!parsed.ok) return reject(parsed.error)

    const repository = c.get('hostedRepository')
    const now = c.get('now')()
    const before = await repository.cap(provider)
    await repository.setCap(provider, parsed.capCents, by, now)
    telemetry.trace(SCOPE, 'hosted cap changed', {
      provider,
      beforeEur: before ? before.capCents / 100 : null,
      afterEur: parsed.capCents / 100,
      by,
    })
    return c.json({
      provider: await providerView(
        repository,
        provider,
        monthOf(now),
        c.get('configuredProviders'),
      ),
    } satisfies HostedProviderAnswer)
  })
