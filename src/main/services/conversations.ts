import { app } from 'electron'
import { join } from 'path'
import { ConversationService } from './ConversationService'
import { aiService } from './AIService'

export const conversationService = new ConversationService(
  () => join(app.getPath('userData'), 'conversations'),
  aiService.sessions
)
