import '@fontsource-variable/libre-franklin'
import '@fontsource-variable/archivo/standard.css'
import '@fontsource/barlow-semi-condensed/400.css'
import '@fontsource/barlow-semi-condensed/500.css'
import '@fontsource/barlow-semi-condensed/600.css'
import '@fontsource/barlow-semi-condensed/700.css'
import '@fontsource-variable/inter'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '@fontsource-variable/figtree'
import '@fontsource/instrument-serif/400.css'
import '@fontsource/instrument-serif/400-italic.css'
import '@fontsource-variable/hanken-grotesk'
import '@fontsource-variable/mona-sans/wdth.css'
import './styles/base.css'
import './styles/options.css'
import './styles/stage.css'
import './styles/ambient.css'

import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { OptionContext, type OptionId, type ScreenId, screens } from './options'
import { Home } from './screens/Home'
import { Jobs } from './screens/Jobs'
import { Library } from './screens/Library'
import { Machines } from './screens/Machines'
import { Make } from './screens/Make'
import { Models } from './screens/Models'
import { Review } from './screens/Review'
import { roomArtFor } from './screens/ambient'
import { Settings } from './screens/Settings'
import { useRoom } from './room'
import { Shell } from './Shell'

const parseHash = (): { option: OptionId; screen: ScreenId } => {
  const [, option = 'a', screen = 'home'] = window.location.hash.split('/')
  const knownOption = (['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const).find((candidate) => candidate === option) ?? 'a'
  const knownScreen = screens.find((candidate) => candidate.id === screen)?.id ?? 'home'
  return { option: knownOption, screen: knownScreen }
}

const screenComponents: Record<ScreenId, () => React.JSX.Element | null> = {
  home: Home,
  make: Make,
  library: Library,
  review: Review,
  jobs: Jobs,
  machines: Machines,
  models: Models,
  settings: Settings,
}

const App = () => {
  const [route, setRoute] = useState(parseHash)

  useEffect(() => {
    const onHashChange = () => setRoute(parseHash())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.option = route.option
  }, [route.option])

  useRoom(route.option === 'f' ? roomArtFor(route.screen) : null)

  const Screen = screenComponents[route.screen]

  return (
    <OptionContext.Provider value={route.option}>
      <Shell screen={route.screen}>
        <Screen />
      </Shell>
    </OptionContext.Provider>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('No #root element')
createRoot(root).render(<App />)
