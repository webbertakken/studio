// The navigation registry (information-architecture.md, Navigation). A module adds its entry when
// it ships a screen; nothing links to a screen that does not exist (architecture.md, Modules).
import {
  AudioLines,
  Compass,
  Cpu,
  Gamepad2,
  Images,
  Inbox,
  LayoutGrid,
  Lightbulb,
  ListChecks,
  type LucideIcon,
  MessageSquareText,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Trophy,
} from 'lucide-react'
import type { AppView } from '../shared/apps'

/** `more`: only in More on a phone, and linked from Settings on a desktop. */
export type NavPlace = 'primary' | 'foot' | 'more'

export type NavEntry = {
  readonly id: string
  readonly label: string
  readonly to: string
  readonly icon: LucideIcon
  readonly place: NavPlace
  /** Kept in the phone's bottom bar; everything else is under More. */
  readonly onPhoneBar: boolean
  /** Shown only while this holds for the apps the person sees; always shown without it. */
  readonly shownWhen?: (apps: ReadonlyArray<AppView>) => boolean
  /** Current only on its own path, not on the paths below it. */
  readonly exact?: boolean
}

/** The approved apps the person may install or has installed: what the app store offers. */
export const storeApps = (apps: ReadonlyArray<AppView>): ReadonlyArray<AppView> =>
  apps.filter((app) => app.status === 'approved')

/** The one entry that carries a mark: how many answers wait to be read. */
export const REPORTS_ENTRY = 'reports'

export const navigation: ReadonlyArray<NavEntry> = [
  { id: 'make', label: 'Make', to: '/', icon: Sparkles, place: 'primary', onPhoneBar: true },
  {
    id: 'games',
    label: 'Games',
    to: '/games',
    icon: Gamepad2,
    place: 'primary',
    onPhoneBar: true,
  },
  {
    id: 'brainstorm',
    label: 'Brainstorm',
    to: '/brainstorm',
    icon: Lightbulb,
    place: 'primary',
    onPhoneBar: false,
  },
  {
    id: 'audition',
    label: 'Audition',
    to: '/audition',
    icon: AudioLines,
    place: 'primary',
    onPhoneBar: false,
  },
  {
    id: 'library',
    label: 'Library',
    to: '/library',
    icon: Images,
    place: 'primary',
    onPhoneBar: true,
  },
  {
    id: 'explore',
    label: 'Explore',
    to: '/explore',
    icon: Compass,
    place: 'primary',
    onPhoneBar: false,
  },
  {
    id: 'review',
    label: 'Review',
    to: '/review',
    icon: Inbox,
    place: 'primary',
    onPhoneBar: false,
  },
  { id: 'jobs', label: 'Jobs', to: '/jobs', icon: ListChecks, place: 'primary', onPhoneBar: false },
  {
    id: 'benchmarks',
    label: 'Benchmarks',
    to: '/benchmarks',
    icon: Trophy,
    place: 'primary',
    onPhoneBar: false,
  },
  {
    id: 'machines',
    label: 'Machines',
    to: '/machines',
    icon: Cpu,
    place: 'foot',
    onPhoneBar: false,
  },
  {
    id: 'models',
    label: 'Models',
    to: '/models',
    icon: SlidersHorizontal,
    place: 'more',
    onPhoneBar: false,
  },
  {
    id: 'apps',
    label: 'Apps',
    to: '/apps',
    icon: LayoutGrid,
    place: 'foot',
    onPhoneBar: false,
    shownWhen: (apps) => storeApps(apps).length > 0,
    exact: true,
  },
  {
    id: 'settings',
    label: 'Settings',
    to: '/settings',
    icon: Settings,
    place: 'foot',
    onPhoneBar: false,
  },
  {
    id: REPORTS_ENTRY,
    label: 'My reports',
    to: '/reports',
    icon: MessageSquareText,
    place: 'foot',
    onPhoneBar: false,
  },
]

/** The bottom bar holds at most this many entries before More. */
export const PHONE_BAR_ENTRIES_MAX = 4

const shown = (entry: NavEntry, apps: ReadonlyArray<AppView>): boolean =>
  entry.shownWhen?.(apps) ?? true

export const railEntries = (
  place: NavPlace,
  apps: ReadonlyArray<AppView> = [],
): ReadonlyArray<NavEntry> =>
  navigation.filter((entry) => entry.place === place && shown(entry, apps))

export const phoneBarEntries = (): ReadonlyArray<NavEntry> =>
  navigation.filter((entry) => entry.onPhoneBar).slice(0, PHONE_BAR_ENTRIES_MAX)

/** What More lists on a phone: every entry the bottom bar leaves out. */
export const moreEntries = (apps: ReadonlyArray<AppView>): ReadonlyArray<NavEntry> => {
  const onBar = new Set(phoneBarEntries().map((entry) => entry.id))
  return navigation.filter((entry) => !onBar.has(entry.id) && shown(entry, apps))
}

/** A connected app's menu group (connected-apps.md, In the shell): approved apps the person installed, in order. */
export type AppNavGroup = {
  readonly appId: string
  readonly name: string
  readonly icon: string
  readonly entries: ReadonlyArray<{
    readonly entryId: string
    readonly label: string
    readonly section: string | undefined
    readonly to: string
  }>
}

export const appNavGroups = (apps: ReadonlyArray<AppView>): ReadonlyArray<AppNavGroup> =>
  apps
    .filter((app) => app.status === 'approved' && app.installed)
    .map((app) => ({
      appId: app.id,
      name: app.name,
      icon: app.icon,
      entries: app.entries.map((entry) => ({
        entryId: entry.id,
        label: entry.label,
        section: entry.section,
        to: `/apps/${app.id}/${entry.id}`,
      })),
    }))

/** Whether a studio path is inside a connected app, so More stays current on a phone. */
export const isAppPath = (pathname: string): boolean => pathname.startsWith('/apps/')
