import type {
  AIMessage,
  BreakGlassEntry,
  AISettings,
  AIStreamChunk,
  AIStreamErrorEvent,
  DbToolContext,
  ModelQueryResult,
  PretendResult,
  TableDescription,
  ToolActivityEvent
} from '../../../shared/types'

/** The database readers the model's tools call — injected, so this module never imports the service */
export interface DatabaseReaders {
  describe(ctx: DbToolContext, table: string): Promise<TableDescription>
  query(ctx: DbToolContext, sql: string): Promise<ModelQueryResult>
  dryRun(
    ctx: DbToolContext,
    sql: string
  ): Promise<{ affected: number | null; ms: number; notDryRun: string | null }>
  affecting(
    ctx: DbToolContext,
    sql: string,
    expected: number | null
  ): Promise<{ affected: number; ms: number }>
  /** Whether the connection counts as production, and whether the project lets the assistant write there */
  environment(
    ctx: DbToolContext
  ): Promise<{ assessment: EnvironmentAssessment; allowWrites: boolean }>
  /** One DDL statement for real (break glass only) */
  runDdl(ctx: DbToolContext, sql: string): Promise<{ ms: number }>
}
import type { ToolRequests } from './toolRequests'
import type { EnvironmentAssessment } from '../../../shared/environment'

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
  projectPath?: string
  settings: AISettings
  signal: AbortSignal
  emit: ChatEmitter
  requests: ToolRequests
  /** The drawer's connection, when the renderer has one: the database tools exist only then */
  database?: DbToolContext
  db?: DatabaseReaders
  migrations?: MigrationOps
  /** Break glass for a project: asked at each gate; records what ran while it is on */
  breakGlass?: BreakGlassHooks
}

export interface BreakGlassHooks {
  active(projectPath: string): boolean
  record(e: Omit<BreakGlassEntry, 'at'>): Promise<void>
}

/** The migration preview and the folder listing, for propose_migration */
export interface MigrationOps {
  pretend(ctx: DbToolContext, source: string): Promise<PretendResult>
  existing(projectPath: string): Promise<string[]>
}
