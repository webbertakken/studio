import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { developmentSignInPlugin } from './build/developmentSignInPlugin.ts'
import { roomTokensPlugin } from './build/roomTokensPlugin.ts'
import { wasmModulePlugin } from './build/wasmModulePlugin.ts'

// Logic runs in Node; screens and controls (*.test.tsx) in jsdom.
export default defineConfig({
  plugins: [developmentSignInPlugin(), react(), roomTokensPlugin(), wasmModulePlugin()],
  define: { STUDIO_RELEASE: JSON.stringify('0123abc') },
  test: {
    // A test that starts the real worker takes seconds on a busy machine. Projects do not inherit
    // these from the root config.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'logic',
          environment: 'node',
          // The picture codecs' .wasm files go through wasmModulePlugin, not Node's loader.
          server: { deps: { inline: [/@jsquash/] } },
          include: [
            'src/**/*.test.ts',
            'scripts/**/*.test.ts',
            'build/**/*.test.ts',
            'cli/**/*.test.ts',
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'screens',
          environment: 'jsdom',
          include: ['src/**/*.test.tsx'],
          setupFiles: ['./src/test/quietTelemetry.ts', './src/test/setup.tsx'],
        },
      },
    ],
  },
})
