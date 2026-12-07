import type { Plugin } from 'vite'
import { roomTokensCss } from '../src/design/roomTokens.ts'

const ID = 'virtual:room-tokens.css'
const RESOLVED = `\0${ID}`

/** Serves the room's custom properties from the token table, so CSS and tests share one source. */
export const roomTokensPlugin = (): Plugin => ({
  name: 'studio-room-tokens',
  resolveId: (id) => (id === ID ? RESOLVED : undefined),
  load: (id) => (id === RESOLVED ? roomTokensCss() : undefined),
})
