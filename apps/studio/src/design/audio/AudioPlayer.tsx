// The studio's audio player (information-architecture.md, Audio player): Play or Pause, where it is in the take and how
// long it lasts, a scrubber, and the studio's one volume with a mute. One take plays at a time. In a row it starts as
// a Play pill and opens its scrubber and volume once played; on a stage it shows them from the start.
import { Pause, Play, Volume1, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { Pill, StateWord } from '../controls'
import { studioVolume, type VolumeStore } from './volume'

/** The take playing now: starting another pauses it. */
let playingNow: HTMLAudioElement | null = null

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
const deviceSetsVolume = (() => {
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

const VolumeControl = ({ volume, title }: { volume: VolumeStore; title: string }) => {
  const { level, muted } = useSyncExternalStore(volume.subscribe, volume.read, volume.read)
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

export const AudioPlayer = ({
  src,
  title,
  compact = false,
  volume = studioVolume,
}: {
  src: string
  /** What plays, said to a screen reader beside each control. */
  title: string
  /** In a row: a Play pill until it is first played. */
  compact?: boolean
  volume?: VolumeStore
}) => {
  const audio = useRef<HTMLAudioElement>(null)
  const timeId = useId()
  const [playing, setPlaying] = useState(false)
  const [started, setStarted] = useState(!compact)
  const [failed, setFailed] = useState(false)
  const [position, setPosition] = useState(0)
  const [length, setLength] = useState(Number.NaN)
  const { level, muted } = useSyncExternalStore(volume.subscribe, volume.read, volume.read)

  useEffect(() => {
    const element = audio.current
    if (!element) return
    element.volume = level
    element.muted = muted
  }, [level, muted])

  // A player that leaves the page stops its take.
  useEffect(() => {
    const element = audio.current
    return () => {
      element?.pause()
      if (playingNow === element) playingNow = null
    }
  }, [])

  const toggle = () => {
    const element = audio.current
    if (!element) return
    if (!element.paused) {
      element.pause()
      return
    }
    if (playingNow && playingNow !== element) playingNow.pause()
    playingNow = element
    setStarted(true)
    setFailed(false)
    void element.play().catch(() => {
      setPlaying(false)
      setFailed(true)
    })
  }

  const known = Number.isFinite(length) && length > 0
  return (
    <span className="player" data-compact={compact ? 'true' : undefined} data-open={started}>
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => setLength(event.currentTarget.duration)}
        onDurationChange={(event) => setLength(event.currentTarget.duration)}
        onError={() => {
          setPlaying(false)
          setFailed(true)
        }}
      >
        <track kind="captions" label={title} />
      </audio>
      <Pill
        variant={compact ? 'secondary' : 'primary'}
        icon={playing ? Pause : Play}
        aria-describedby={started ? timeId : undefined}
        onClick={toggle}
      >
        {playing ? 'Pause' : 'Play'} <span className="visually-hidden">{title}</span>
      </Pill>
      {started ? (
        <span className="player-bar">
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
            onChange={(event) => {
              const element = audio.current
              const at = Number(event.target.value)
              if (element) element.currentTime = at
              setPosition(at)
            }}
          />
          <span className="player-time type-label" id={timeId}>
            {failed ? (
              <StateWord state="failed">Cannot play</StateWord>
            ) : (
              `${clockWords(position)} / ${clockWords(length)}`
            )}
          </span>
        </span>
      ) : null}
      {started ? <VolumeControl volume={volume} title={title} /> : null}
    </span>
  )
}
