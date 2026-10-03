import type {
  AIContext,
  AIMessage,
  AISettings,
  AIStreamChunk,
  AIStreamErrorEvent,
  ToolActivityEvent
} from '../../../shared/types'
import type { ToolRequests } from './toolRequests'

export interface ChatEmitter {
  streamChunk(chunk: AIStreamChunk): void
  toolActivity(activity: ToolActivityEvent): void
  streamError(error: AIStreamErrorEvent): void
}

/** Everything a chat loop needs for one assistant turn. */
export interface ChatRun {
  conversationId: string
  messageId: string
  messages: AIMessage[]
  context?: AIContext
  settings: AISettings
  signal: AbortSignal
  emit: ChatEmitter
  requests: ToolRequests
}
