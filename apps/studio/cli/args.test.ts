import { describe, expect, it } from 'vitest'
import { parseArgs } from './args'

describe('parseArgs', () => {
  it('reads positionals, valued flags and boolean flags', () => {
    expect(
      parseArgs(['set', 'retire', '3f2a', '--reason', 'halo around it', '--dry-run', '--json']),
    ).toEqual({
      positionals: ['set', 'retire', '3f2a'],
      flags: { reason: 'halo around it', 'dry-run': true, json: true },
    })
  })

  it('reads --flag=value, and a flag with nothing after it', () => {
    expect(parseArgs(['sets', 'list', '--status=live,testing', '--category'])).toEqual({
      positionals: ['sets', 'list'],
      flags: { status: 'live,testing', category: true },
    })
  })

  it("never takes a boolean flag's neighbour as its value", () => {
    expect(parseArgs(['sets', 'list', '--new', 'extra'])).toEqual({
      positionals: ['sets', 'list', 'extra'],
      flags: { new: true },
    })
  })
})
