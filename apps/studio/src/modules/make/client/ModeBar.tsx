// Make's mode (information-architecture.md, Make): a segmented control of the modes that can run, and
// one link naming those that need setup first.
import { Link } from '@tanstack/react-router'
import type { MakeMode, MakeModes } from '../../../shared/types/playground'

export const MODE_LABEL: Readonly<Record<MakeMode, string>> = {
  image: 'Image',
  edit: 'Edit',
  svg: 'SVG',
  '3d': '3D',
  sound: 'Sound',
  music: 'Music',
}

/** "Sound and Music need setup", "Music needs setup". */
export const setupWords = (modes: ReadonlyArray<MakeMode>): string => {
  const names = modes.map((mode) => MODE_LABEL[mode])
  const listed =
    names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
  return `${listed} ${names.length > 1 ? 'need' : 'needs'} setup`
}

/** Provider keys set up Sound and Music; models set up the rest. */
const setupPlaceOf = (modes: ReadonlyArray<MakeMode>) =>
  modes.every((mode) => mode === 'sound' || mode === 'music') ? '/settings/keys' : '/models'

export const ModeBar = ({
  modes,
  shown,
  onPick,
}: {
  modes: MakeModes
  shown: MakeMode
  onPick: (mode: MakeMode) => void
}) => {
  if (modes.ready.length < 2 && modes.needsSetup.length === 0) return null
  return (
    <div className="mode-bar">
      {modes.ready.length > 1 ? (
        <div className="segmented" role="radiogroup" aria-label="Mode">
          {modes.ready.map((mode) => (
            <label key={mode} className="segment">
              <input
                type="radio"
                name="make-mode"
                value={mode}
                checked={shown === mode}
                onChange={() => onPick(mode)}
              />
              <span>{MODE_LABEL[mode]}</span>
            </label>
          ))}
        </div>
      ) : null}
      {modes.needsSetup.length > 0 ? (
        <Link className="quiet type-label setup-link" to={setupPlaceOf(modes.needsSetup)}>
          {setupWords(modes.needsSetup)}
        </Link>
      ) : null}
    </div>
  )
}
