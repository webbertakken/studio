import type { GlobalJobView } from '../../../shared/types/worker'

const kindWords: Record<string, string> = {
  image: 'Picture',
  edit: 'Edit',
  svg: 'Drawing',
  sound: 'Sound',
  music: 'Music',
  mesh: 'Model',
  audio_judge: 'Hearing',
  tests: 'Tests',
}

/** What a run is called: its prompt, else its kind; one whose words are another's is called private, or lent. */
export const runTitleOf = ({
  prompt,
  kind,
  isPrivate,
  lent,
}: Pick<GlobalJobView, 'prompt' | 'kind' | 'isPrivate' | 'lent'>): string => {
  if (isPrivate) return lent ? 'Lent run' : 'Private run'
  return prompt?.trim() || kindWords[kind] || kind
}
