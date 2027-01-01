// The Picture chip (information-architecture.md, Make): starts from a picture of the maker's own, picked here, pasted,
// or dropped anywhere on the page.
import { ImagePlus } from 'lucide-react'
import { useRef } from 'react'
import { Chip } from '../../../design/controls'
import { usePictureHanded } from '../../../design/usePictureHanded'

export const PictureChip = ({
  label,
  disabled = false,
  onPicked,
}: {
  /** What the picture is picked for, as a screen reader says it. */
  label: string
  disabled?: boolean
  onPicked: (file: File) => void
}) => {
  const file = useRef<HTMLInputElement>(null)
  const held = usePictureHanded(onPicked, !disabled)
  return (
    <>
      <Chip
        icon={ImagePlus}
        data-held={held || undefined}
        onClick={() => file.current?.click()}
        disabled={disabled}
      >
        Picture
      </Chip>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="visually-hidden"
        tabIndex={-1}
        aria-label={label}
        onChange={(event) => {
          const picked = event.target.files?.[0]
          if (picked) onPicked(picked)
          // The same file can be picked again after a refusal.
          event.target.value = ''
        }}
      />
    </>
  )
}
