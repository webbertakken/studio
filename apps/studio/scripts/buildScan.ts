// What must never ship in a build (architecture.md, Sign in for development): the development
// sign-in's route and label, and the local secrets file Vite copies beside the Worker.

export type BuiltFile = { readonly path: string; readonly content: string }

export type ScanFinding = { readonly path: string; readonly reason: string }

export const FORBIDDEN_TEXT: ReadonlyArray<{ readonly text: string; readonly reason: string }> = [
  { text: '/development/sign-in', reason: 'the development sign-in route' },
  { text: 'Sign in for development', reason: 'the development sign-in label' },
]

const FORBIDDEN_FILES: ReadonlyArray<{ readonly name: string; readonly reason: string }> = [
  { name: '.dev.vars', reason: 'local secrets' },
]

export const scanBuild = (files: ReadonlyArray<BuiltFile>): ReadonlyArray<ScanFinding> =>
  files.flatMap((file) => [
    ...FORBIDDEN_FILES.filter(({ name }) => file.path.split('/').at(-1) === name).map(
      ({ reason }) => ({
        path: file.path,
        reason,
      }),
    ),
    ...FORBIDDEN_TEXT.filter(({ text }) => file.content.includes(text)).map(({ reason }) => ({
      path: file.path,
      reason,
    })),
  ])
