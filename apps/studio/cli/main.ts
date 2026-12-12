/**
 * `yarn studio`: the studio CLI for agents and Webber (docs/specs/015-studio/agent-access.md#the-studio-cli).
 * Compact text by default, `--json` for machines, distinct exit codes, never a prompt.
 */

import { spawn } from 'node:child_process'
import { parseArgs } from './args'
import {
  agentClient,
  StudioError,
  studioUrl,
  TokenFile,
  type StudioErrorKind,
} from './client/index'
import { COMMANDS } from './commands/index'
import { commandHelp, findCommand, helpText, type CommandContext } from './registry'

const EXIT_CODES: Record<StudioErrorKind, number> = {
  unexpected: 1,
  usage: 2,
  notFound: 3,
  auth: 4,
  conflict: 5,
  rateLimited: 6,
  network: 7,
}

export type CliIo = {
  readonly out: (text: string) => void
  readonly error: (text: string) => void
  readonly fetchImpl: typeof fetch
  readonly tokenFile: TokenFile
  readonly openBrowser: (url: string) => Promise<boolean>
}

/** Opens a link with the desktop's opener; false when there is none. */
export const openInBrowser = (url: string): Promise<boolean> =>
  new Promise((resolve) => {
    const opener =
      process.platform === 'darwin'
        ? 'open'
        : process.platform === 'win32'
          ? 'explorer'
          : 'xdg-open'
    try {
      const child = spawn(opener, [url], { detached: true, stdio: 'ignore' })
      child.once('error', () => resolve(false))
      child.once('spawn', () => {
        child.unref()
        resolve(true)
      })
    } catch {
      resolve(false)
    }
  })

/** Runs one command line; answers its exit code. */
/**
 * The folder a relative path names (agent-access.md, The studio CLI, Paths): yarn runs the CLI in
 * the studio workspace; the root `studio` script passes the caller's folder as `STUDIO_CALLER_FOLDER`.
 */
export const callerFolder = (
  env: Readonly<Record<string, string | undefined>>,
  current: string,
): string => env.STUDIO_CALLER_FOLDER ?? current

export async function runCli(argv: ReadonlyArray<string>, io: CliIo): Promise<number> {
  const args = parseArgs(argv)
  const [first, ...rest] = args.positionals
  if (!first || first === 'help' || (args.flags.help === true && !first)) {
    const named = first === 'help' ? findCommand(COMMANDS, rest) : null
    io.out(named ? commandHelp(named.command) : helpText(COMMANDS))
    return 0
  }
  const found = findCommand(COMMANDS, args.positionals)
  if (!found) {
    io.error(`Unknown command: ${args.positionals.join(' ')}; nothing was sent`)
    io.error('fix: yarn studio help')
    return EXIT_CODES.usage
  }
  if (args.flags.help === true) {
    io.out(commandHelp(found.command))
    return 0
  }
  const studio = studioUrl(typeof args.flags.studio === 'string' ? args.flags.studio : null)
  let client: ReturnType<typeof agentClient> | null = null
  const context: CommandContext = {
    args,
    operands: found.operands,
    studio,
    client: () => (client ??= agentClient(studio, io.tokenFile, io.fetchImpl)),
    tokenFile: io.tokenFile,
    fetchImpl: io.fetchImpl,
    say: io.error,
    openBrowser: io.openBrowser,
  }
  try {
    const result = await found.command.run(context)
    io.out(args.flags.json === true ? JSON.stringify(result.json) : result.lines.join('\n'))
    return 0
  } catch (error) {
    if (error instanceof StudioError) {
      io.error(error.message)
      if (error.fix) io.error(`fix: ${error.fix}`)
      return EXIT_CODES[error.kind]
    }
    io.error(
      `Unexpected: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    )
    return EXIT_CODES.unexpected
  }
}

if (process.argv[1]?.endsWith('main.ts')) {
  process.chdir(callerFolder(process.env, process.cwd()))
  const code = await runCli(process.argv.slice(2), {
    out: (text) => process.stdout.write(`${text}\n`),
    error: (text) => process.stderr.write(`${text}\n`),
    fetchImpl: fetch,
    tokenFile: new TokenFile(),
    openBrowser: openInBrowser,
  })
  process.exitCode = code
}
