const REDACTED_HEADERS = ['authorization', 'x-studio-proxy-key', 'cookie', 'set-cookie'] as const
const REDACTED_VALUE = '[REDACTED]'

/**
 * Creates a plain object from headers with sensitive values redacted.
 * Accepts Headers object or Record<string, string>.
 */
export function redactHeaders(headers: Headers | Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {}

  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      result[key] = REDACTED_HEADERS.some((h) => h === key.toLowerCase()) ? REDACTED_VALUE : value
    })
  } else {
    for (const [key, value] of Object.entries(headers)) {
      result[key] = REDACTED_HEADERS.some((h) => h === key.toLowerCase()) ? REDACTED_VALUE : value
    }
  }

  return result
}
