// Rules: architecture.md, Sign in for development: it exists under `vite dev` only.
import { describe, expect, it } from 'vitest'
import {
  DEVELOPMENT_MODULES,
  loadDevelopmentModule,
  resolveDevelopmentModule,
} from './developmentSignInPlugin'

describe('the development sign-in modules', () => {
  it('resolve to the real modules under vite dev', () => {
    expect(resolveDevelopmentModule('virtual:development-sign-in', true)).toBe(
      DEVELOPMENT_MODULES['virtual:development-sign-in'].serve,
    )
  })

  it('resolve to empty modules in a build', () => {
    const id = resolveDevelopmentModule('virtual:development-sign-in-form', false) ?? ''
    expect(loadDevelopmentModule(id)).toBe('export const DevelopmentSignIn = undefined')
  })

  it('leave every other import alone', () => {
    expect(resolveDevelopmentModule('react', false)).toBeUndefined()
    expect(loadDevelopmentModule('react')).toBeUndefined()
  })
})
