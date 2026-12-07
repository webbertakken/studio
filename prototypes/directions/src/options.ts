import { createContext, useContext } from 'react'

export type OptionId = 'a' | 'b' | 'c' | 'd'
export type NavModel = 'rail' | 'top' | 'command'
export type ScreenId = 'home' | 'make' | 'library' | 'review' | 'jobs' | 'machines' | 'models' | 'settings'

export const options: Record<OptionId, { readonly name: string; readonly nav: NavModel }> = {
  a: { name: 'Registrar', nav: 'rail' },
  b: { name: 'Print room', nav: 'top' },
  c: { name: 'Departures', nav: 'command' },
  d: { name: 'Standard', nav: 'rail' },
}

export const screens: ReadonlyArray<{ readonly id: ScreenId; readonly title: string }> = [
  { id: 'home', title: 'Home' },
  { id: 'make', title: 'Make' },
  { id: 'library', title: 'Library' },
  { id: 'review', title: 'Review' },
  { id: 'jobs', title: 'Jobs' },
  { id: 'machines', title: 'Machines' },
  { id: 'models', title: 'Models' },
  { id: 'settings', title: 'Settings' },
]

export const OptionContext = createContext<OptionId>('a')

export const useOption = (): OptionId => useContext(OptionContext)

export const href = (option: OptionId, screen: ScreenId): string => `#/${option}/${screen}`
