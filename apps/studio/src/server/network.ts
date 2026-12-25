// Which network a request comes from, and the limits counted by it (architecture.md, What a stranger may write).
import { telemetry } from '../shared/telemetry'

/** The groups of an IPv6 address that name its network: a home or a server is handed at least a whole /64. */
const NETWORK_GROUPS = 4
const ADDRESS_GROUPS = 8

/** One key for requests whose address Cloudflare did not name: they share one allowance. */
const UNKNOWN_NETWORK = 'unknown'

const groupsOf = (half: string): string[] => (half === '' ? [] : half.split(':'))

const networkOfAddress = (address: string): string => {
  if (!address.includes(':')) return address
  const [head = '', tail] = address.toLowerCase().split('::')
  const before = groupsOf(head)
  const after = tail === undefined ? [] : groupsOf(tail)
  const zeros = Array.from(
    { length: Math.max(0, ADDRESS_GROUPS - before.length - after.length) },
    () => '0',
  )
  const network = [...before, ...zeros, ...after].slice(0, NETWORK_GROUPS)
  return `${network.map((group) => group.replace(/^0+(?=.)/, '')).join(':')}::/64`
}

/** The network a request comes from: an IPv4 address, or the /64 of an IPv6 one. Only Cloudflare's own header counts. */
export const networkOf = (request: Request): string => {
  const address = request.headers.get('cf-connecting-ip')?.trim()
  return address ? networkOfAddress(address) : UNKNOWN_NETWORK
}

/** Whether this network may do `what` once more; Cloudflare counts it in each of its locations. */
export const withinNetworkRate = async (
  limiter: RateLimit | undefined,
  what: string,
  request: Request,
): Promise<boolean> => {
  if (!limiter) {
    telemetry.incident(
      'access',
      'a limit by network has no binding and counts nothing',
      { what },
      {
        once: `no-limiter:${what}`,
      },
    )
    return true
  }
  const { success } = await limiter.limit({ key: `${what}:${networkOf(request)}` })
  if (!success) telemetry.trace('access', 'a network is over its limit', { what })
  return success
}
