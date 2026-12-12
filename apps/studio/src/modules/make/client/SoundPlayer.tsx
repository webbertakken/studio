// A sound plays by a button: its words are its prompt, said beside it (information-architecture.md,
// Library and Make).
import { Play, Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Pill } from '../../../design/controls'

export const SoundPlayer = ({
  src,
  words,
  variant = 'primary',
}: {
  src: string
  words: string
  variant?: 'primary' | 'secondary'
}) => {
  const [playing, setPlaying] = useState<HTMLAudioElement | null>(null)
  useEffect(() => () => playing?.pause(), [playing])
  const toggle = () => {
    if (playing) {
      playing.pause()
      setPlaying(null)
      return
    }
    const sound = new Audio(src)
    sound.addEventListener('ended', () => setPlaying(null))
    void sound.play().then(
      () => setPlaying(sound),
      () => setPlaying(null),
    )
  }
  return (
    <Pill variant={variant} icon={playing ? Square : Play} onClick={toggle}>
      {playing ? 'Stop' : 'Play'} <span className="visually-hidden">{words}</span>
    </Pill>
  )
}
