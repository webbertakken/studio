import type { Plugin } from 'vite'

/**
 * The Cloudflare plugin copies .dev.vars beside the built Worker for `vite preview`; a build that
 * can be deployed never holds local secrets, so it is taken out again (scripts/buildScan.ts).
 */
export const noLocalSecretsPlugin = (): Plugin => ({
  name: 'studio-no-local-secrets',
  generateBundle: {
    order: 'post',
    handler: (_options, bundle) => {
      for (const fileName of Object.keys(bundle)) {
        if (fileName === '.dev.vars' || fileName.startsWith('.dev.vars.')) delete bundle[fileName]
      }
    },
  },
})
