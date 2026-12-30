/**
 * The command registry: every command's path, usage, summary and flags, from which help is
 * generated, so help and behaviour never drift.
 */

import type { ParsedArgs } from './args'
import type { StudioClient, TokenFile } from './client/index'
import { StudioError } from './client/index'

export type CommandContext = {
  readonly args: ParsedArgs
  /** The command's own positionals, after its path. */
  readonly operands: ReadonlyArray<string>
  readonly studio: string
  /** A client acting as the signed-in agent; created on first use. */
  readonly client: () => StudioClient
  readonly tokenFile: TokenFile
  readonly fetchImpl: typeof fetch
  /** Prints a line at once (for progress that cannot wait for the result). */
  readonly say: (line: string) => void
  /** Lets so many milliseconds pass between two looks; a test shortens it. */
  readonly pause?: (milliseconds: number) => Promise<void>
  /** Opens a link in the browser; false when none could be opened. */
  readonly openBrowser: (url: string) => Promise<boolean>
}

type CommandResult = {
  /** The compact view. */
  readonly lines: ReadonlyArray<string>
  /** What `--json` prints: the studio's answer. */
  readonly json: unknown
}

export type Command = {
  readonly path: ReadonlyArray<string>
  /** Arguments after the path, e.g. `<id> --reason <text>`. */
  readonly usage: string
  readonly summary: string
  /** Flags with one line each, for `help <command>`. */
  readonly flags?: Readonly<Record<string, string>>
  readonly run: (context: CommandContext) => Promise<CommandResult>
}

/** A usage error: what was wrong and one command that fixes it; nothing was sent. */
export const usage = (message: string, fix: string): StudioError =>
  new StudioError('usage', `${message}; nothing was sent`, { fix })

/** A flag's text value, or null. */
export const textFlag = (context: CommandContext, name: string): string | null => {
  const value = context.args.flags[name]
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

/** The command's `index`th operand, or a usage error naming the command's usage. */
export const operand = (context: CommandContext, command: Command, index: number, name: string) => {
  const value = context.operands[index]
  if (!value) {
    throw usage(`Missing ${name}`, `yarn studio ${command.path.join(' ')} ${command.usage}`)
  }
  return value
}

/** The longest command whose path starts `positionals`, with its operands. */
export const findCommand = (
  commands: ReadonlyArray<Command>,
  positionals: ReadonlyArray<string>,
): { command: Command; operands: ReadonlyArray<string> } | null => {
  const matches = commands
    .filter((command) => command.path.every((part, index) => positionals[index] === part))
    .toSorted((left, right) => right.path.length - left.path.length)
  const command = matches[0]
  return command ? { command, operands: positionals.slice(command.path.length) } : null
}

/** Top-level help: one line per command. */
export const helpText = (commands: ReadonlyArray<Command>): string =>
  [
    'yarn studio <command> [--json] [--studio <url>]',
    '',
    ...commands.map(
      (command) => `  ${[...command.path, command.usage].join(' ').trim()}  ${command.summary}`,
    ),
    '',
    'yarn studio help <command> explains one. Exit: 0 ok, 2 usage, 3 not found, 4 auth,',
    '5 conflict, 6 rate limited, 7 studio unreachable, 1 unexpected.',
  ].join('\n')

/** One command's help. */
export const commandHelp = (command: Command): string =>
  [
    `yarn studio ${[...command.path, command.usage].join(' ').trim()}`,
    `  ${command.summary}`,
    ...Object.entries(command.flags ?? {}).map(([flag, text]) => `  --${flag}  ${text}`),
    "  --json  print the studio's answer as JSON",
  ].join('\n')
