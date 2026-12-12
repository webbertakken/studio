/** Wrangler bundles `.wasm` imports as precompiled modules (a `CompiledWasm` rule). */
declare module '*.wasm' {
  const module: WebAssembly.Module
  export default module
}

/** The PNG codec ships wasm-bindgen typings for its `.wasm`; wrangler still hands it over as a module. */
declare module '@jsquash/png/codec/pkg/squoosh_png_bg.wasm' {
  const module: WebAssembly.Module
  export default module
}
