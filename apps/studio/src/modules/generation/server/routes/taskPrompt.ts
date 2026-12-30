import type { WorkerTaskPayload } from '../../../../shared'
import { unreachable } from '../../../../shared/kernel'

export function extractPromptFromTask(task: WorkerTaskPayload): string {
  switch (task.kind) {
    case 'image':
      return task.prompt
    case 'llm':
      return task.messages[task.messages.length - 1]?.content ?? ''
    case 'audio_stt':
      return task.inputUrl
    case 'audio_tts':
      return task.text
    case 'video':
      return task.prompt
    // A picture-to-3D or picture-to-SVG job has no words; its picture URL is a capability, never a prompt.
    case 'mesh':
    case 'svg':
      return ''
    // A conversion's "prompt" is what it converts: the pinned source and its file.
    case 'model_convert':
      return `${task.source} ${task.file}`
    case 'sound':
      return task.prompt
    case 'music':
      return task.caption
    case 'audio_judge':
      return task.brief
    default:
      return unreachable(task)
  }
}
