import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { developmentSignInPlugin } from './build/developmentSignInPlugin.ts'
import { roomTokensPlugin } from './build/roomTokensPlugin.ts'

// Logic runs in Node; screens and controls (*.test.tsx) in jsdom.
export default defineConfig({
  plugins: [developmentSignInPlugin(), react(), roomTokensPlugin()],
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'logic',
          environment: 'node',
          include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'build/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'screens',
          environment: 'jsdom',
          include: ['src/**/*.test.tsx'],
          setupFiles: ['./src/test/quietTelemetry.ts', './src/test/setup.ts'],
        },
      },
    ],
  },
})
