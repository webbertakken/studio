// Tests read telemetry as structured entries (installTelemetrySink), never as console prose.
import { afterAll } from 'vitest'
import { installTelemetrySink } from './telemetrySink'

const quiet = installTelemetrySink()

afterAll(() => {
  quiet.uninstall()
})
