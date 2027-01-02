import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { forgetKeptValues } from '../design/kept'
import { unspeakable } from './spokenNames'

afterEach(() => {
  const misnamed = unspeakable(document)
  cleanup()
  forgetKeptValues()
  if (misnamed.length > 0)
    throw new Error(`A control's name leaves out what it reads:\n${misnamed.join('\n')}`)
})
