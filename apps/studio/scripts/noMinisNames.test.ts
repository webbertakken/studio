// Rules: scope.md (Migration from minis studio): no minis game id or tool name lives in the studio's code; a game
// tool belongs to its connected app. Tests may name minis as an example connected app.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const appRoot = resolve(import.meta.dirname, '..')

/** Minis' game ids and tool names, and the app's own name. */
const MINIS_NAMES =
  /findTheDifferences|Find the Differences|\bftd|\bFTD|glimpse|logicPuzzles|doodle|gameOfElements|bonaken|\btrivia|\bminis\b|minis\.gg/i

const sourcesUnder = (folder: string): string[] =>
  readdirSync(join(appRoot, folder), { recursive: true, withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name),
    )
    .map((entry) => join(entry.parentPath, entry.name))

describe('the studio names no minis game or tool', () => {
  it('holds none in its production source', () => {
    const found = ['src', 'cli'].flatMap(sourcesUnder).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          MINIS_NAMES.test(line) ? [`${relative(appRoot, file)}:${index + 1}: ${line.trim()}`] : [],
        ),
    )
    expect(found).toEqual([])
  })
})
