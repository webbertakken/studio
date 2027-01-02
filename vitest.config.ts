import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: ['apps/*/vitest.config.ts'],
    maxWorkers: 4,
    // What tests read without importing it: `--changed`, as a push asks for, runs them all when one of these changed.
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      '**/yarn.lock',
      '**/migrations/*.sql',
      '**/build/*Plugin.ts',
      '**/src/test/{setup.tsx,spokenNames.tsx,quietTelemetry.ts}',
    ],
  },
})
