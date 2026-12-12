/**
 * The port every hosted provider client implements (docs/specs/015-studio/hosted-models.md,
 * "Providers"). The gateway speaks only this, so tests swap in a fake and
 * no test can reach a real provider.
 */

import type { HostedCall } from '../../../shared/hosted/calls'
import type { HostedProvider } from '../../../shared/hosted/providers'
import type { HostedRequestInput } from '../../../shared/hosted/requests'
import type { HostedRoute } from '../../../shared/hosted/routes'
import { requireOk } from '../../../shared/kernel'

export type HostedPictures = {
  /** The base picture's bytes (removal and edit). */
  readonly image: Uint8Array | null
  /** The selection's mask, white where the picture may change (masked routes). */
  readonly mask: Uint8Array | null
}

export type ProviderSubmit =
  | {
      readonly kind: 'accepted'
      readonly taskId: string
      readonly pollingUrl: string
      readonly uploads: ReadonlyArray<string>
      /** What the provider says the call costs (BFL's `cost`), in micro-dollars, if it says. */
      readonly quotedMicroUsd: number | null
    }
  | {
      readonly kind: 'rejected'
      readonly status: number
      readonly message: string
      readonly uploads: ReadonlyArray<string>
    }
  | {
      readonly kind: 'unreachable'
      readonly message: string
      readonly uploads: ReadonlyArray<string>
    }

export type ProviderPoll =
  | { readonly kind: 'pending' }
  | {
      readonly kind: 'ready'
      readonly pictureUrl: string
      /** The provider's settled cost; null when it does not say (the estimate stands). */
      readonly settledMicroUsd: number | null
    }
  | { readonly kind: 'failed'; readonly message: string; readonly settledMicroUsd: number }

export type HostedProviderClient = {
  readonly provider: HostedProvider
  /** Send one call. Never throws for a provider answer; a dropped connection is `unreachable`. */
  readonly submit: (
    route: HostedRoute,
    request: HostedRequestInput,
    pictures: HostedPictures,
  ) => Promise<ProviderSubmit>
  /** Ask how a sent call is doing. Throws when the provider cannot be asked right now. */
  readonly poll: (call: Pick<HostedCall, 'taskId' | 'pollingUrl'>) => Promise<ProviderPoll>
  /** The finished picture's bytes; throws when it cannot be had (retried on the next poll). */
  readonly download: (url: string) => Promise<Uint8Array>
  /** Remove the provider's copies of a call's inputs. */
  readonly cleanup: (uploads: ReadonlyArray<string>) => Promise<void>
}

/** A provider's own error message, short and never carrying our request. */
export const providerMessage = async (response: Response): Promise<string> => {
  const text = await response.text().catch(() => '')
  return `${response.status}${text ? `: ${text}` : ''}`.replace(/\s+/g, ' ').trim()
}

/** Whether a provider-given address may receive our key: the provider's own origin family. */
export const isProviderAddress = (url: string, base: string, family: string): boolean => {
  try {
    const target = new URL(url)
    const own = new URL(base)
    if (target.origin === own.origin) return true
    return (
      target.protocol === 'https:' &&
      (target.hostname === family || target.hostname.endsWith(`.${family}`))
    )
  } catch {
    return false
  }
}

/** Download a picture, refusing one larger than the limit. */
export const downloadPicture = async (
  fetcher: typeof fetch,
  url: string,
  maxBytes: number,
): Promise<Uint8Array> => {
  const response = await fetcher(url)
  requireOk(response, 'Picture download')
  const declared = Number(response.headers.get('content-length') ?? '0')
  if (declared > maxBytes) throw new Error(`picture of ${declared} bytes is over the limit`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.byteLength > maxBytes)
    throw new Error(`picture of ${bytes.byteLength} bytes is over the limit`)
  return bytes
}

/** The largest finished picture the studio downloads: a 2 MP PNG is under 8 MB. */
export const HOSTED_MAX_PICTURE_BYTES = 20 * 1024 * 1024
