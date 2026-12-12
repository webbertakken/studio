import type { Locale } from './Locale'

/** The forms of a counted word: `one` and `other` always, the other categories where the locale has them. */
export type PluralForms = Readonly<Partial<Record<Intl.LDMLPluralRule, string>>> & {
  readonly one: string
  readonly other: string
}

const rulesByLocaleAndType = new Map<string, Intl.PluralRules>()

/** One `Intl.PluralRules` per locale and type, made on first use. */
const rulesOf = (locale: Locale, type: Intl.PluralRuleType): Intl.PluralRules => {
  const id = `${locale}:${type}`
  let rules = rulesByLocaleAndType.get(id)
  if (rules === undefined) {
    rules = new Intl.PluralRules(locale, { type })
    rulesByLocaleAndType.set(id, rules)
  }
  return rules
}

/**
 * The plural category a count or a place takes in a locale (docs/specs/027-language/locale.md, Numbers, dates and
 * lists): `one` for exactly one British count, `few` for a British 3rd. The one home of `Intl.PluralRules`; a
 * sentence in a catalogue chooses through `plural` and `selectordinal` in its template (`MessageFormat`).
 */
export const PluralCategory = {
  /** The category of a count: "1 hint" is `one`, "0 hints" and "2 hints" are `other`. */
  cardinal: (count: number, locale: Locale): Intl.LDMLPluralRule =>
    rulesOf(locale, 'cardinal').select(count),

  /** The category of a place: 1st is `one`, 2nd `two`, 3rd `few`, 4th `other`, in British English. */
  ordinal: (place: number, locale: Locale): Intl.LDMLPluralRule =>
    rulesOf(locale, 'ordinal').select(place),

  /** The form of a counted word the count takes: `other` for a category the forms leave out. */
  form: (count: number, forms: PluralForms, locale: Locale): string =>
    forms[PluralCategory.cardinal(count, locale)] ?? forms.other,
} as const
