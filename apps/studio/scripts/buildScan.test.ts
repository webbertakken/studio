// Rules: architecture.md, Sign in for development: CI scans the built files for its route and label.
import { describe, expect, it } from 'vitest'
import { scanBuild } from './buildScan'

describe('scanBuild', () => {
  it('passes a clean build', () => {
    expect(scanBuild([{ path: 'assets/index.js', content: 'Continue with Google' }])).toEqual([])
  })

  it('finds the development route and label', () => {
    expect(
      scanBuild([
        { path: 'bundle/index.js', content: 'app.post("/development/sign-in")' },
        { path: 'assets/index.js', content: '"Sign in for development"' },
      ]),
    ).toEqual([
      { path: 'bundle/index.js', reason: 'the development sign-in route' },
      { path: 'assets/index.js', reason: 'the development sign-in label' },
    ])
  })

  it('finds a local secrets file', () => {
    expect(scanBuild([{ path: 'bundle/.dev.vars', content: 'MODE=development' }])).toEqual([
      { path: 'bundle/.dev.vars', reason: 'local secrets' },
    ])
  })
})
