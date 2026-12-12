import { isOneOf } from '../patterns/isOneOf'

/**
 * The interface locales and how one is chosen (docs/specs/027-language/locale.md): the page's address on the
 * search surface, else the player's choice, else the browser's language, else British English.
 */

const LOCALES = ['en-GB', 'nl-NL'] as const

/** An interface locale, as a BCP 47 tag. */
export type Locale = (typeof LOCALES)[number]

const ADDRESS_PREFIX: Readonly<Record<Locale, string>> = { 'en-GB': '', 'nl-NL': 'nl' }
const LANGUAGE: Readonly<Record<Locale, string>> = { 'en-GB': 'en', 'nl-NL': 'nl' }
const OWN_NAME: Readonly<Record<Locale, string>> = { 'en-GB': 'English', 'nl-NL': 'Nederlands' }

/**
 * The locales a visitor is given by their browser's language. A locale joins once every surface a player meets
 * speaks it whole; until then only a player's own choice reaches it (locale.md, default).
 */
const LIVE: readonly Locale[] = ['en-GB']

/** What a locale is chosen from, in the order it wins. */
export type LocaleSources = {
  /** The language of the page's address, on the search surface only. */
  readonly address: Locale | undefined
  /** The player's own choice, when they made one. */
  readonly chosen: Locale | undefined
  /** `navigator.languages`, most preferred first. */
  readonly languages: readonly string[]
}

const fromLanguages = (
  languages: readonly string[],
  among: readonly Locale[],
): Locale | undefined => {
  for (const tag of languages) {
    const language = tag.toLowerCase().split('-')[0]
    const found = among.find((locale) => LANGUAGE[locale] === language)
    if (found !== undefined) return found
  }
  return undefined
}

const ofPrefixedPath = (pathname: string): Locale | undefined =>
  LOCALES.find((locale) => {
    const prefix = ADDRESS_PREFIX[locale]
    return prefix !== '' && (pathname === `/${prefix}` || pathname.startsWith(`/${prefix}/`))
  })

export const Locale = {
  /** Every interface locale, the source first. */
  all: LOCALES,
  /** The locale every catalogue is written in first, and the one a missing line falls back to. */
  source: 'en-GB' satisfies Locale,
  live: LIVE,
  is: (value: unknown): value is Locale => isOneOf(LOCALES, value),
  /** The path prefix of a locale's pages: none for English, the language alone otherwise. */
  addressPrefix: (locale: Locale): string => ADDRESS_PREFIX[locale],
  /** The language of a locale, as `<html lang>` and `hreflang` carry it. */
  language: (locale: Locale): string => LANGUAGE[locale],
  /** The locale's name in its own language, as a language choice offers it. */
  ownName: (locale: Locale): string => OWN_NAME[locale],
  /** The locale a path's prefix names (`/nl/...`), or `undefined` for an unprefixed path. */
  ofPrefixedPath: (pathname: string): Locale | undefined => ofPrefixedPath(pathname),
  /** A path without its locale prefix (`/nl/library` → `/library`, `/nl` → `/`); an unprefixed path as it is. */
  unprefixed: (pathname: string): string => {
    const locale = ofPrefixedPath(pathname)
    if (locale === undefined) return pathname
    const rest = pathname.slice(ADDRESS_PREFIX[locale].length + 1)
    return rest === '' ? '/' : rest
  },
  /** A page's address in a locale: the path under the locale's prefix (`/library` → `/nl/library`, `/` → `/nl`). */
  addressOf: (locale: Locale, path: string): string => {
    const prefix = ADDRESS_PREFIX[locale]
    if (prefix === '') return path
    return path === '/' ? `/${prefix}` : `/${prefix}${path}`
  },
  /** The first of the browser's languages that a live locale speaks. */
  fromLanguages: (
    languages: readonly string[],
    live: readonly Locale[] = LIVE,
  ): Locale | undefined => fromLanguages(languages, live),
  /** The address on the surface, else the player's choice, else the browser's language among the live locales. */
  choose: ({ address, chosen, languages }: LocaleSources, live: readonly Locale[] = LIVE): Locale =>
    address ?? chosen ?? fromLanguages(languages, live) ?? 'en-GB',
} as const
