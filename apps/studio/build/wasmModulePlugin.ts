import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/**
 * Under Vitest, a `.wasm` import answers a compiled `WebAssembly.Module`, as wrangler's `CompiledWasm`
 * rule does in the Worker bundle; so route tests can load the modules that decode pictures.
 */
export const wasmModulePlugin = (): Plugin => ({
  name: 'studio:wasm-module',
  enforce: 'pre',
  load(id) {
    if (!id.endsWith('.wasm')) return null
    const bytes = readFileSync(id).toString('base64')
    return `export default await WebAssembly.compile(Uint8Array.from(atob('${bytes}'), (c) => c.charCodeAt(0)))`
  },
})
