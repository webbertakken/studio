// Tests read telemetry as structured entries (captureTelemetry), never as console prose.
import { afterAll } from 'vitest'
import { captureTelemetry } from '../shared/telemetry'

const quiet = captureTelemetry()

afterAll(() => {
  quiet.restore()
})
