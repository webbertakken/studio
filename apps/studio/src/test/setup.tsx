import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { forgetKeptValues } from '../design/kept'

afterEach(() => {
  cleanup()
  forgetKeptValues()
})
