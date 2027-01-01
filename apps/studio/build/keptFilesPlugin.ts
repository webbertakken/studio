import type { Plugin } from 'vite'

/** Where the build puts what it names by its content; the page itself lies outside. */
const NAMED_BY_CONTENT = 'assets/'

const KEPT = '  Cache-Control: public, max-age=31536000, immutable'

/** The `_headers` that lets a browser keep these files, as Cloudflare reads it. */
export const keptFiles = (files: readonly string[]): string =>
  files
    .filter((file) => file.startsWith(NAMED_BY_CONTENT))
    .map((file) => `/${file}\n${KEPT}\n`)
    .join('')

/**
 * Lets a browser keep each file of the app (docs/specs/003-system-architecture/architecture.md, What a browser keeps).
 * Every file is named, never `/assets/*`: a file that is not there is answered with the page, and a browser that kept
 * the page under a script's name could not open the studio again.
 */
export const keptFilesPlugin = (): Plugin => ({
  name: 'studio-kept-files',
  applyToEnvironment: ({ name }) => name === 'client',
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: keptFiles(Object.keys(bundle).toSorted()),
      })
    },
  },
})
