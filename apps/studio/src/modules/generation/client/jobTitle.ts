import type { GlobalJobView } from '../../../shared/types/worker'

const kindWords: Record<string, string> = {
  image: 'Picture',
  edit: 'Edit',
  svg: 'Drawing',
  sound: 'Sound',
  music: 'Music',
  mesh: 'Model',
  audio_judge: 'Hearing',
}

/** What a run is called: its prompt, else its kind; another member's private run is called that. */
export const runTitleOf = (job: Pick<GlobalJobView, 'prompt' | 'kind' | 'isPrivate'>): string =>
  job.isPrivate ? 'Private run' : job.prompt?.trim() || kindWords[job.kind] || job.kind
