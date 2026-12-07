// Present under `vite dev`, undefined in a build (build/developmentSignInPlugin.ts).
declare module 'virtual:development-sign-in' {
  // oxlint-disable-next-line typescript/consistent-type-imports -- an ambient module cannot import a relative path
  type Routes = typeof import('./developmentSignIn').developmentSignIn
  export const developmentSignIn: Routes | undefined
}
