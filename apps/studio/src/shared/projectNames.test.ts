// Rules: public-api.md (Projects): the stored ids stay; people read names.
import { describe, expect, it } from 'vitest'
import { projectName } from './projectNames'

describe('projectName', () => {
  it('names the studio’s own projects in words and keeps any other id', () => {
    expect(projectName('__prototype__')).toBe('Playground')
    expect(projectName('adhoc')).toBe('Ad hoc')
    expect(projectName('minis-ftd')).toBe('minis-ftd')
  })
})
