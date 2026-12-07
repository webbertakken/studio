import { resolve } from 'node:path'
import type { Plugin } from 'vite'

const source = (path: string) => resolve(import.meta.dirname, '..', path)

/** Ids the app imports; under `vite dev` they are the real modules, in a build they are empty. */
export const DEVELOPMENT_MODULES = {
  'virtual:development-sign-in': {
    serve: source('src/server/auth/developmentSignIn.ts'),
    build: 'export const developmentSignIn = undefined',
  },
  'virtual:development-sign-in-form': {
    serve: source('src/client/screens/DevelopmentSignIn.tsx'),
    build: 'export const DevelopmentSignIn = undefined',
  },
}

type DevelopmentModuleId = keyof typeof DEVELOPMENT_MODULES

const isDevelopmentModule = (id: string): id is DevelopmentModuleId =>
  Object.hasOwn(DEVELOPMENT_MODULES, id)

const EMPTY_PREFIX = '\0empty:'

/** Where an import goes: the real module when serving, an empty one in a build, else untouched. */
export const resolveDevelopmentModule = (id: string, serving: boolean): string | undefined => {
  if (!isDevelopmentModule(id)) return undefined
  return serving ? DEVELOPMENT_MODULES[id].serve : `${EMPTY_PREFIX}${id}`
}

/** The source of an empty development module; undefined for any other id. */
export const loadDevelopmentModule = (id: string): string | undefined => {
  if (!id.startsWith(EMPTY_PREFIX)) return undefined
  const name = id.slice(EMPTY_PREFIX.length)
  return isDevelopmentModule(name) ? DEVELOPMENT_MODULES[name].build : undefined
}

/**
 * Sign in for development exists under `vite dev` (and Vitest) only (architecture.md); a build
 * resolves its modules to nothing, so neither its route nor its form can ship.
 */
export const developmentSignInPlugin = (): Plugin => {
  let serving = false
  return {
    name: 'studio-development-sign-in',
    enforce: 'pre',
    configResolved: (config) => {
      serving = config.command === 'serve'
    },
    resolveId: (id) => resolveDevelopmentModule(id, serving),
    load: (id) => loadDevelopmentModule(id),
  }
}
