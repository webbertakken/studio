// Present under `vite dev`, undefined in a build (build/developmentSignInPlugin.ts).
declare module 'virtual:development-sign-in-form' {
  // oxlint-disable-next-line typescript/consistent-type-imports -- an ambient module cannot import a relative path
  type Form = typeof import('./screens/DevelopmentSignIn').DevelopmentSignIn
  export const DevelopmentSignIn: Form | undefined
}
