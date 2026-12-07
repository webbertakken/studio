// The navigation registry (information-architecture.md, Navigation). A module adds its entry when
// it ships a screen; nothing links to a screen that does not exist (architecture.md, Modules).
import { House, type LucideIcon, Settings } from 'lucide-react'

export type NavPlace = 'primary' | 'foot'

export type NavEntry = {
  readonly id: string
  readonly label: string
  readonly to: string
  readonly icon: LucideIcon
  readonly place: NavPlace
  /** Kept in the phone's bottom bar; everything else is under More. */
  readonly onPhoneBar: boolean
}

export const navigation: ReadonlyArray<NavEntry> = [
  { id: 'home', label: 'Home', to: '/', icon: House, place: 'primary', onPhoneBar: true },
  {
    id: 'settings',
    label: 'Settings',
    to: '/settings',
    icon: Settings,
    place: 'foot',
    onPhoneBar: false,
  },
]

/** The bottom bar holds at most this many entries before More (Home, Make, Library, Review). */
export const PHONE_BAR_ENTRIES_MAX = 4

export const railEntries = (place: NavPlace): ReadonlyArray<NavEntry> =>
  navigation.filter((entry) => entry.place === place)

export const phoneBarEntries = (): ReadonlyArray<NavEntry> =>
  navigation.filter((entry) => entry.onPhoneBar).slice(0, PHONE_BAR_ENTRIES_MAX)

/** What More lists on a phone: every entry the bottom bar leaves out. */
export const moreEntries = (): ReadonlyArray<NavEntry> => {
  const onBar = new Set(phoneBarEntries().map((entry) => entry.id))
  return navigation.filter((entry) => !onBar.has(entry.id))
}
