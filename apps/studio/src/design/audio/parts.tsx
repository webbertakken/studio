// The parts every audio player shares (information-architecture.md, Audio player): one take sounding at a time, the
// clock, the scrubber and the studio's one volume with its mute.
import { Volume1, Volume2, VolumeX } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import type { VolumeStore } from './volume'

/** The element sounding now: whichever player starts next pauses it. */
let sounding: HTMLAudioElement | null = null

/** `element` is about to sound: the one sounding before it pauses. */
export const claimSound = (element: HTMLAudioElement): void => {
  if (sounding && sounding !== element) sounding.pause()
  sounding = element
}

/** `element` is leaving the page. */
export const releaseSound = (element: HTMLAudioElement | null): void => {
  if (element && sounding === element) sounding = null
}

/** `1:05`; an unknown length reads `-:--`. */
export const clockWords = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '-:--'
  const whole = Math.floor(seconds)
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const rest = String(whole % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

/** Whether this device lets a page set the volume: iOS keeps it to its own buttons and reads back full. */
export const deviceSetsVolume = (() => {
  let known: boolean | null = null
  return (): boolean => {
    if (known === null) {
      try {
        const probe = new Audio()
        probe.volume = 0.5
        known = probe.volume === 0.5
      } catch {
        known = false
      }
    }
    return known
  }
})()

/** The studio's volume as it is now, kept in step with every change. */
export const useVolume = (volume: VolumeStore) =>
  useSyncExternalStore(volume.subscribe, volume.read, volume.read)

/** The element follows the studio's volume. */
export const applyVolume = (
  element: HTMLAudioElement | null,
  level: number,
  muted: boolean,
): void => {
  if (!element) return
  element.volume = level
  element.muted = muted
}

export const VolumeControl = ({ volume, title }: { volume: VolumeStore; title: string }) => {
  const { level, muted } = useVolume(volume)
  const silent = muted || level === 0
  const Icon = silent ? VolumeX : level < 0.5 ? Volume1 : Volume2
  const heard = silent ? 0 : Math.round(level * 100)
  return (
    <span className="player-volume">
      <button
        type="button"
        className="player-icon"
        aria-label={silent ? `Unmute ${title}` : `Mute ${title}`}
        aria-pressed={silent}
        onClick={() => (level === 0 ? volume.setLevel(0.5) : volume.setMuted(!muted))}
      >
        <Icon aria-hidden="true" />
      </button>
      {deviceSetsVolume() ? (
        <input
          className="player-range player-level"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={silent ? 0 : level}
          aria-label="Volume"
          aria-valuetext={`${heard} %`}
          style={{ ['--filled' as string]: `${heard}%` }}
          onChange={(event) => volume.setLevel(Number(event.target.value))}
        />
      ) : null}
    </span>
  )
}

export const Scrubber = ({
  title,
  position,
  length,
  onSeek,
}: {
  title: string
  position: number
  length: number
  onSeek: (seconds: number) => void
}) => {
  const known = Number.isFinite(length) && length > 0
  return (
    <input
      className="player-range player-seek"
      type="range"
      min={0}
      max={known ? length : 0}
      step={0.1}
      value={known ? Math.min(position, length) : 0}
      disabled={!known}
      aria-label={`Position in ${title}`}
      aria-valuetext={`${clockWords(position)} of ${clockWords(length)}`}
      style={{ ['--filled' as string]: `${known ? (position / length) * 100 : 0}%` }}
      onChange={(event) => onSeek(Number(event.target.value))}
    />
  )
}
