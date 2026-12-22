/**
 * The provider keys the studio calls out with (docs/specs/015-studio/studio-platform.md#provider-keys):
 * Worker secrets, set with `cf workers secrets update`. Absent or blank means not configured, and a call
 * that needs one is refused by name instead of reaching the provider with an empty key.
 * Only names and a configured flag ever leave this module, never a value.
 */
import { Codec, Tolerant, type Decoder } from '../kernel'

/** The studio tools a provider key alone powers. */
export const STUDIO_TOOL_IDS = ['music', 'sfx'] as const
export type StudioToolId = (typeof STUDIO_TOOL_IDS)[number]

// `tool`: the studio tool the key alone powers, off (hidden) while the key is missing.
const PROVIDER_KEYS = [
  { secret: 'ELEVENLABS_API_KEY', provider: 'ElevenLabs', usedFor: 'sound effects', tool: 'sfx' },
  { secret: 'APIFRAME_API_KEY', provider: 'Apiframe', usedFor: 'music', tool: 'music' },
  {
    secret: 'BFL_API_KEY',
    provider: 'Black Forest Labs',
    usedFor: 'hosted image models',
    tool: null,
  },
  {
    secret: 'REPLICATE_API_TOKEN',
    provider: 'Replicate',
    usedFor: 'hosted image models',
    tool: null,
  },
] as const satisfies ReadonlyArray<{
  secret: string
  provider: string
  usedFor: string
  tool: StudioToolId | null
}>

export type ProviderKeyName = (typeof PROVIDER_KEYS)[number]['secret']

export type ProviderKeyStatus = {
  readonly secret: ProviderKeyName
  readonly provider: string
  readonly usedFor: string
  readonly tool: StudioToolId | null
  readonly configured: boolean
}

/**
 * A key as the studio answers it. The keys and the tools are lists a newer server can grow: a newer
 * key is dropped and a newer tool reads as none (the tool is not in this build), each logged once.
 */
const decodeProviderKeyStatus: Decoder<ProviderKeyStatus> = Codec.object({
  secret: Codec.growable(PROVIDER_KEYS.map(({ secret }) => secret)),
  provider: Codec.string,
  usedFor: Codec.string,
  tool: Tolerant.fallback(
    Codec.nullable(Codec.growable(STUDIO_TOOL_IDS)),
    null,
    'provider key tool',
  ),
  configured: Codec.boolean,
})

/** `GET /providers/keys`: names only, never a value. */
export type ProviderKeysAnswer = { readonly keys: readonly ProviderKeyStatus[] }

export const decodeProviderKeysAnswer: Decoder<ProviderKeysAnswer> = Codec.object({
  keys: Tolerant.list(decodeProviderKeyStatus, 'provider key'),
})

type KeyEnv = Partial<Record<ProviderKeyName, string | undefined>>

const isConfigured = (value: string | undefined): boolean => (value ?? '').trim() !== ''

/** Every provider key, with whether this studio has it. */
export function providerKeyStatus(env: KeyEnv): ProviderKeyStatus[] {
  return PROVIDER_KEYS.map(({ secret, provider, usedFor, tool }) => ({
    secret,
    provider,
    usedFor,
    tool,
    configured: isConfigured(env[secret]),
  }))
}

/** The tools that are off on this studio: those whose provider key is missing. */
export function toolsOff(keys: readonly ProviderKeyStatus[]): StudioToolId[] {
  return keys.flatMap(({ tool, configured }) => (tool !== null && !configured ? [tool] : []))
}

/** The refusal a call needing a missing key answers with. */
export const notConfiguredMessage = (secret: ProviderKeyName): string =>
  `${secret} is not configured on this studio`
