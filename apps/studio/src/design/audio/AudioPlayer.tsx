// A sound's own player (information-architecture.md, Audio player): sound effects play where they are listed, songs
// in the player at the bottom. Play or Pause, the scrubber, the time and the studio's one volume. In a row it starts
// as a Play pill and opens its scrubber and volume once played; on a stage it shows them from the start.
import { Pause, Play } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Pill, StateWord } from '../controls'
import {
  applyVolume,
  claimSound,
  clockWords,
  releaseSound,
  Scrubber,
  useVolume,
  VolumeControl,
} from './parts'
import { studioVolume, type VolumeStore } from './volume'

export { clockWords } from './parts'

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
  const { level, muted } = useVolume(volume)

  useEffect(() => applyVolume(audio.current, level, muted), [level, muted])

  // A player that leaves the page stops its take.
  useEffect(() => {
    const element = audio.current
    return () => {
      element?.pause()
      releaseSound(element)
    }
  }, [])

  const toggle = () => {
    const element = audio.current
    if (!element) return
    if (!element.paused) {
      element.pause()
      return
    }
    claimSound(element)
    setStarted(true)
    setFailed(false)
    void element.play().catch(() => {
      setPlaying(false)
      setFailed(true)
    })
  }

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
          <Scrubber
            title={title}
            position={position}
            length={length}
            onSeek={(at) => {
              if (audio.current) audio.current.currentTime = at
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
