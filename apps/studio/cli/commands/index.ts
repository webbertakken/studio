import type { Command } from '../registry'
import { auditionCommands } from './audition'
import { authCommands } from './auth'
import { benchmarkCommands } from './benchmark'
import { brainstormCommands } from './brainstorm'
import { defaultsCommands } from './defaults'
import { gamesCommands } from './games'
import { jobCommands } from './jobs'
import { judgeCommands } from './judge'
import { modelCommands } from './model'
import { modelParameterCommands } from './modelParameters'
import { musicPromptCommands } from './musicPrompts'
import { playgroundCommands } from './playground'
import { playgroundSvgCommands } from './playgroundSvg'
import { reportsCommands } from './reports'
import { sfxCommands } from './sfx'
import { studioCommands } from './studio'
import { workerCommands } from './workers'

/** Every command, in the order help lists them. */
export const COMMANDS: ReadonlyArray<Command> = [
  ...authCommands,
  ...studioCommands,
  ...jobCommands,
  ...workerCommands,
  ...defaultsCommands,
  ...sfxCommands,
  ...judgeCommands,
  ...benchmarkCommands,
  ...auditionCommands,
  ...gamesCommands,
  ...reportsCommands,
  ...musicPromptCommands,
  ...playgroundCommands,
  ...playgroundSvgCommands,
  ...brainstormCommands,
  ...modelCommands,
  ...modelParameterCommands,
]
