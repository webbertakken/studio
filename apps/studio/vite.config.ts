import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { developmentSignInPlugin } from './build/developmentSignInPlugin.ts'
import { noLocalSecretsPlugin } from './build/noLocalSecretsPlugin.ts'
import { roomTokensPlugin } from './build/roomTokensPlugin.ts'

/** The studio's fixed local port; the prototype keeps 5300. */
export const STUDIO_DEV_PORT = 5400

export default defineConfig({
  plugins: [
    developmentSignInPlugin(),
    // No remote bindings locally: Workers AI stays unbound, so Brainstorming writes its fixed words.
    cloudflare({ remoteBindings: false }),
    react(),
    roomTokensPlugin(),
    noLocalSecretsPlugin(),
  ],
  server: { port: STUDIO_DEV_PORT, strictPort: true, host: '127.0.0.1' },
  preview: { port: STUDIO_DEV_PORT + 1, strictPort: true, host: '127.0.0.1' },
})
