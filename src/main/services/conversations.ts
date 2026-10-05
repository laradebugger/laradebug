import { app } from 'electron'
import { join } from 'path'
import { ConversationService } from './ConversationService'
import { aiService } from './AIService'
import { migrationLedger } from './ai/migrationLedger'

export const conversationService = new ConversationService(
  () => join(app.getPath('userData'), 'conversations'),
  aiService.sessions,
  (c) => migrationLedger.restore(c.id, Object.values(c.migrations ?? {}))
)
