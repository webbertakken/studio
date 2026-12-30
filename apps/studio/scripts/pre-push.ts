/** Git's pre-push hook (.husky/pre-push): runs the checks that `pushGate.ts` picks, and refuses the push if one fails. */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { checksFor } from './pushGate.ts'

/** Git tells its hooks which repository they are for; the checks ask git themselves, each from its own folder. */
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
)

const leftMainAt = (commit: string): string | null => {
  const { status, stdout } = spawnSync('git', ['merge-base', 'origin/main', commit], {
    env,
    encoding: 'utf8',
  })
  return status === 0 ? stdout.trim() : null
}

const run = (...command: readonly string[]): void => {
  const { status, error } = spawnSync('yarn', command, {
    env,
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  if (error) throw error
  if (status !== 0) {
    process.stderr.write(`pre-push: yarn ${command.join(' ')} failed, so nothing was pushed\n`)
    process.exit(1)
  }
}

const checks = checksFor(readFileSync(0, 'utf8'), leftMainAt)
if (checks.tests === 'none') {
  process.stdout.write('pre-push: no commit that main lacks, so nothing to check\n')
  process.exit(0)
}
run('format:check')
run('lint')
run('typecheck')
if (checks.tests === 'all') run('test')
else run('test', '--changed', checks.since)
