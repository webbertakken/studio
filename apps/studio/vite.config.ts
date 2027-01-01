import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { developmentSignInPlugin } from './build/developmentSignInPlugin.ts'
import { keptFilesPlugin } from './build/keptFilesPlugin.ts'
import { releasePlugin } from './build/releasePlugin.ts'
import { roomTokensPlugin } from './build/roomTokensPlugin.ts'

/** The studio's fixed local port; the prototype keeps 5300. */
export const STUDIO_DEV_PORT = 5400

/**
 * The libraries stand in files of their own. They change far less often than the app, so a deploy leaves them in every
 * browser that has them; three.js is apart from the rest, since only the 3D viewer reads it, and so is what takes the
 * picture of a page, since only a report does.
 */
const LIBRARY_FILES = [
  { name: 'three', test: /node_modules[\\/]three[\\/]/, priority: 2 },
  { name: 'screenshot', test: /node_modules[\\/]modern-screenshot[\\/]/, priority: 2 },
  { name: 'libraries', test: /node_modules[\\/]/, priority: 1 },
]

export default defineConfig({
  plugins: [
    developmentSignInPlugin(),
    // No remote bindings locally: a local studio reaches nothing of the account.
    cloudflare({ remoteBindings: false }),
    react(),
    keptFilesPlugin(),
    releasePlugin(),
    roomTokensPlugin(),
  ],
  environments: {
    client: {
      build: { rolldownOptions: { output: { codeSplitting: { groups: LIBRARY_FILES } } } },
    },
  },
  server: { port: STUDIO_DEV_PORT, strictPort: true, host: '127.0.0.1' },
  preview: { port: STUDIO_DEV_PORT + 1, strictPort: true, host: '127.0.0.1' },
})
