/**
 * Command-line arguments: positionals, and `--flag value`, `--flag=value` or a bare boolean flag.
 */

/** Flags that take no value. */
const BOOLEAN_FLAGS: ReadonlySet<string> = new Set([
  'json',
  'dry-run',
  'new',
  'help',
  'unused',
  'release',
  'confirm-remote',
  'open',
  'anew',
  'idea',
])

export type ParsedArgs = {
  readonly positionals: ReadonlyArray<string>
  readonly flags: Readonly<Record<string, string | true>>
}

export function parseArgs(argv: ReadonlyArray<string>): ParsedArgs {
  const positionals: string[] = []
  const flags: Record<string, string | true> = {}
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? ''
    if (!argument.startsWith('--') || argument === '--') {
      positionals.push(argument)
      continue
    }
    const body = argument.slice(2)
    const equals = body.indexOf('=')
    if (equals >= 0) {
      flags[body.slice(0, equals)] = body.slice(equals + 1)
      continue
    }
    const next = argv[index + 1]
    if (BOOLEAN_FLAGS.has(body) || next === undefined || next.startsWith('--')) {
      flags[body] = true
      continue
    }
    flags[body] = next
    index += 1
  }
  return { positionals, flags }
}
