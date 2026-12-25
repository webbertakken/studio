import type { GlobalJobView } from '../../../shared/types/worker'

const kindWords: Record<string, string> = {
  image: 'Picture',
  edit: 'Edit',
  svg: 'Drawing',
  sound: 'Sound',
  music: 'Music',
  mesh: 'Model',
}

/** What a run is called: its prompt, else its kind. */
export const runTitleOf = (job: Pick<GlobalJobView, 'prompt' | 'kind'>): string =>
  job.prompt?.trim() || kindWords[job.kind] || job.kind
