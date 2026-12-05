/**
 * Shared type definitions used across main, preload, and renderer processes
 * This is the single source of truth for all type definitions
 */

// ============ Output Formats ============

export type OutputFormat = 'plain' | 'json' | 'xml' | 'html' | 'php-dump' | 'csv' | 'sql'

// ============ Captured values ============

// A value as the runner captured it: a bounded tree built by LaradebugRunner::capture()
export type ValueNode =
  | { t: 'null' }
  | { t: 'bool'; v: boolean }
  | { t: 'int'; v: number }
  | { t: 'float'; v: number | 'NAN' | 'INF' | '-INF' }
  | { t: 'string'; v: string; len: number; cut?: true } // len = original length in bytes
  | { t: 'array'; items: ValueEntry[]; count: number; list: boolean; cut?: true; budget?: true }
  | {
      t: 'object'
      class: string
      id: number
      props: ValueProp[]
      count: number
      cut?: true
      budget?: true
    }
  | {
      t: 'model'
      class: string
      id: number
      table: string
      key: { name: string; value: unknown } | null
      exists: boolean
      attributes: ValueProp[]
      casts: Record<string, string>
      dirty: { name: string; original: ValueNode }[]
      relations: RelationInfo[]
      budget?: true // the whole-tree node budget ran out somewhere below
    }
  | {
      t: 'collection'
      class: string
      id: number
      items: ValueEntry[]
      count: number
      model: string | null
      cut?: true
      budget?: true
    }
  | { t: 'closure'; sig: string; file: string | null; line: number | null }
  | { t: 'enum'; class: string; case: string; value: string | number | null }
  | { t: 'date'; class: string; v: string; tz: string } // ISO 8601
  | { t: 'resource'; kind: string }
  | { t: 'depth'; class: string | null } // past maxDepth
  | { t: 'ref'; id: number } // an object already in this tree

export interface ValueEntry {
  k: string | number
  v: ValueNode
}

export interface ValueProp {
  n: string
  vis: 'public' | 'protected' | 'private'
  v: ValueNode
}

export interface RelationInfo {
  name: string
  loaded: boolean
  v?: ValueNode
}

export interface ValueCaptureSettings {
  maxItems: number // children kept per array / collection / object
  maxString: number // bytes kept per string
  maxDepth: number // nesting kept
}

export const DEFAULT_VALUE_CAPTURE: ValueCaptureSettings = {
  maxItems: 200,
  maxString: 10000,
  maxDepth: 8
}

export const VALUE_CAPTURE_BOUNDS = {
  maxItems: [10, 5000],
  maxString: [1000, 1000000],
  maxDepth: [2, 20]
} as const

export function clampValueCapture(
  input: Partial<ValueCaptureSettings> | undefined
): ValueCaptureSettings {
  const clamp = (value: unknown, [min, max]: readonly [number, number], fallback: number) => {
    const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback
    return Math.min(max, Math.max(min, n))
  }
  return {
    maxItems: clamp(input?.maxItems, VALUE_CAPTURE_BOUNDS.maxItems, DEFAULT_VALUE_CAPTURE.maxItems),
    maxString: clamp(
      input?.maxString,
      VALUE_CAPTURE_BOUNDS.maxString,
      DEFAULT_VALUE_CAPTURE.maxString
    ),
    maxDepth: clamp(input?.maxDepth, VALUE_CAPTURE_BOUNDS.maxDepth, DEFAULT_VALUE_CAPTURE.maxDepth)
  }
}

// Guzzle's transfer stats for a captured request, in milliseconds
export interface RequestTiming {
  dns: number
  connect: number
  tls: number
  wait: number
  download: number
}

// What tinker:loadRelation needs to load one relation of one model
export interface RelationLoadInput {
  class: string
  key: unknown
  relation: string
}

// What a project runs on, read through the runner so Docker and SSH answer for the remote
export interface ProjectInfo {
  php: string
  laravel: string
  connection: string
  database: string
  environment?: string // APP_ENV; missing from an answer cached before it was asked
  host?: string
}

// ============ Trail ============

/** The top-level statement a query, request or warning ran in: its first line, and its ledger number when it is a shown expression. */
export interface RunOrigin {
  line: number
  block: number | null
}

// ============ Mosaic ============

export type PanelId = 'output' | 'queries' | 'requests' | 'logs' | 'dumps'
export type StackPanelId = Exclude<PanelId, 'output'>
export const PANEL_IDS: PanelId[] = ['output', 'queries', 'requests', 'logs', 'dumps']
export const STACK_PANEL_IDS: StackPanelId[] = ['queries', 'requests', 'logs', 'dumps']

/** What a project remembers about its mosaic; expanded, trace and hover are not part of it. */
export interface MosaicLayout {
  collapsed: Record<PanelId, boolean>
  sizes: Record<StackPanelId, number> // flex weights, 0.25–8
  split: number // Output column width in %, 20–80
}

export const DEFAULT_MOSAIC_LAYOUT: MosaicLayout = {
  collapsed: { output: false, queries: false, requests: false, logs: false, dumps: false },
  sizes: { queries: 1, requests: 1, logs: 1, dumps: 1 },
  split: 60
}

export function isMosaicLayout(v: unknown): v is MosaicLayout {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  const collapsed = o.collapsed as Record<string, unknown> | undefined
  const sizes = o.sizes as Record<string, unknown> | undefined
  if (!collapsed || !sizes) return false
  if (!PANEL_IDS.every((id) => typeof collapsed[id] === 'boolean')) return false
  if (
    !STACK_PANEL_IDS.every((id) => {
      const n = sizes[id]
      return typeof n === 'number' && Number.isFinite(n) && n >= 0.25 && n <= 8
    })
  )
    return false
  return typeof o.split === 'number' && o.split >= 20 && o.split <= 80
}

// ============ Database drawer layout (per project) ============

export type DatabaseTabSnapshot =
  | { kind: 'table'; table: string }
  | { kind: 'sql'; sql: string }
  | { kind: 'activity' }

export interface DatabaseLayout {
  view: 'closed' | 'open' | 'collapsed' | 'expanded'
  height: number // percent of the editor column, 15–85
  columnWidth: number // the tables column, px, 180–400
  pinned: string[]
  recent: string[] // most recent first, at most 5
  tabs: DatabaseTabSnapshot[]
  activeTab: number | null // index into tabs
  assistantDock?: 'code' | 'drawer' // where the assistant column lives; absent in layouts from before docking
  assistantWidth?: number // px, 280–600, while docked in the drawer
}

export const DEFAULT_DATABASE_LAYOUT: DatabaseLayout = {
  view: 'closed',
  height: 30,
  columnWidth: 230,
  pinned: [],
  recent: [],
  tabs: [],
  activeTab: null,
  assistantDock: 'code',
  assistantWidth: 380
}

const DATABASE_VIEWS = ['closed', 'open', 'collapsed', 'expanded']
const isStringList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string')

export function isDatabaseLayout(v: unknown): v is DatabaseLayout {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  if (!DATABASE_VIEWS.includes(o.view as string)) return false
  if (typeof o.height !== 'number' || o.height < 15 || o.height > 85) return false
  if (typeof o.columnWidth !== 'number' || o.columnWidth < 180 || o.columnWidth > 400) return false
  if (!isStringList(o.pinned) || !isStringList(o.recent)) return false
  if (!Array.isArray(o.tabs)) return false
  for (const t of o.tabs as Record<string, unknown>[]) {
    if (!t || typeof t !== 'object') return false
    if (t.kind === 'table' && typeof t.table === 'string') continue
    if (t.kind === 'sql' && typeof t.sql === 'string') continue
    if (t.kind === 'activity') continue
    return false
  }
  if (o.activeTab !== null) {
    if (typeof o.activeTab !== 'number' || o.activeTab < 0 || o.activeTab >= o.tabs.length)
      return false
  }
  if (o.assistantDock !== undefined && o.assistantDock !== 'code' && o.assistantDock !== 'drawer')
    return false
  if (
    o.assistantWidth !== undefined &&
    (typeof o.assistantWidth !== 'number' || o.assistantWidth < 280 || o.assistantWidth > 600)
  )
    return false
  return true
}

export interface DebuggerStatus {
  isRunning: boolean
  ports: number[] // what the servers actually bound; empty when not running
}

// ============ SQL Types ============

export interface SQLQuery {
  query: string
  bindings: unknown[]
  time: number
  connection?: string
  origin?: RunOrigin
  source?: 'ray' | 'laradumps' // reported through ray() / ds(), not captured by the run
}

// ============ HTTP Types ============

export interface HttpRequest {
  id: string
  timestamp: string
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'
  url: string
  requestHeaders: Record<string, string>
  requestBody: string | null
  statusCode: number | null
  responseHeaders: Record<string, string>
  responseBody: string | null
  duration: number | null
  error: string | null
  timing?: RequestTiming | null
  requestBodySize?: number // present when the body was cut (bytes)
  responseBodySize?: number
  origin?: RunOrigin
}

// ============ Exception Types ============

export interface ExceptionFrame {
  file: string
  line: number
  call?: string | null
  snippet?: string[]
  isVendor: boolean
  isUser?: boolean // a frame inside the code the user ran
}

export interface NormalizedException {
  class: string
  message: string
  file?: string
  line?: number | null
  frames: ExceptionFrame[]
  previous?: { class: string; message: string } | null
}

// ============ Execution Types ============

export type RunStatus = 'ok' | 'error' | 'cancelled' | 'timeout'

// Which expression results a run shows: every expression statement, only what the code
// prints or returns, or decided per run from whether the code prints anything itself
export type ResultMode = 'auto' | 'all' | 'explicit'

// One entry in the output panel: an expression's result, text the code printed, or a PHP warning
export type RunBlock =
  | {
      kind: 'expression'
      index: number
      label: string
      line: number
      text: string
      value?: ValueNode
    }
  | { kind: 'output'; text: string }
  | {
      kind: 'warning'
      level: string
      message: string
      line: number | null
      file: string | null
      origin?: RunOrigin
    }

/** Who ran it: the user from the editor, or the assistant (with the code it ran and the model) */
export type RunSource =
  | { kind: 'user' }
  | { kind: 'assistant'; code: string; model: string }
  | { kind: 'snippet'; name: string; code: string }

export interface ExecutionResult {
  runId: string // run_<uuid>, minted when the result is built
  source: RunSource
  status: RunStatus
  resultMode: 'all' | 'explicit' | null // what the runner settled on; null when it never started
  blocks: RunBlock[]
  exception: NormalizedException | null
  parseError: { message: string; line: number } | null
  notices: string[]
  sqlQueries: SQLQuery[]
  httpRequests: HttpRequest[]
  stderr: string
  exitCode: number | null
  executionTime: number
  output: string // plain-text rendering of the blocks, for history, copy and the AI
}

// ============ Project Types ============

export type ExecutionMode = 'local' | 'sail' | 'docker-compose' | 'docker'

export interface DockerSettings {
  executionMode: ExecutionMode
  // For docker-compose mode
  composePath?: string // Path to docker-compose.yml (default: project root)
  composeService?: string // Service name (default: 'laravel.test' for Sail, 'app' otherwise)
  // For plain docker mode
  containerName?: string // Container name or ID
  // Common
  phpPath?: string // Path to PHP inside container (default: 'php')
  workDir?: string // Working directory inside container (default: /var/www/html)
  // Database overrides (useful when DB runs in Docker on non-standard ports)
  dbHost?: string // Override DB_HOST (e.g., '127.0.0.1', 'host.docker.internal')
  dbPort?: number // Override DB_PORT (e.g., 33060 for MySQL in Docker)
  // Override PHP binary on the host for local execution mode (Herd, Homebrew, etc.).
  // Only honored when executionMode === 'local'. Empty/undefined falls back to resolvePhpPath().
  localPhpPath?: string
}

export type DetectedPhpSource = 'herd' | 'homebrew' | 'mamp' | 'system' | 'path'

export interface DetectedPhp {
  path: string // absolute binary path
  version: string // e.g. "8.3.30"
  source: DetectedPhpSource
  label: string // e.g. "Herd PHP 8.3.30"
  isDefault?: boolean // true if this binary matches the auto-detected default
}

export interface DockerDetectionResult {
  hasSail: boolean
  hasDockerCompose: boolean
  dockerComposeFiles: string[]
  sailServiceName: string | null
  defaultService: string | null
  services: string[]
}

export type SshEnvironment = 'production' | 'staging' | 'testing' | 'development'

export interface SshSettings {
  host: string // hostname or ~/.ssh/config alias
  port: number // default: 22
  user: string // e.g. "deploy"
  authMethod: 'agent' | 'key' // default: 'agent'
  keyPath?: string // e.g. "~/.ssh/id_rsa" (only for 'key' method)
  remotePath: string // e.g. "/var/www/myapp/current" (supports Envoyer/Deployer symlinks)
  remotePhpPath?: string // default: "php"
  label?: string // display name, e.g. "Production"
  environment: SshEnvironment // e.g. "production", "staging"
}

export interface SshConfig extends SshSettings {
  id: string
}

export interface SshTestResult {
  connected: boolean
  artisanFound: boolean
  phpVersion?: string
  laravelVersion?: string
  error?: string
}

export interface Project {
  id: string
  name: string
  path: string
  laravelVersion?: string
  phpVersion?: string
  lastOpened: string
  docker?: DockerSettings
  sshConfigs?: SshConfig[]
  production?: ProductionSettings
}

/** The project's production switches: always treat it as production; let the assistant write there */
export interface ProductionSettings {
  treatAs: boolean
  allowWrites: boolean
}

export interface ValidationResult {
  valid: boolean
  errors: string[]
  projectInfo?: {
    name: string
    laravelVersion: string
    phpVersion: string
    hasDebugger: boolean
  }
}

// ============ Autocomplete Types ============

export interface ClassInfo {
  name: string
  shortName: string
  namespace: string
  filePath: string
  isVendor: boolean
}

export interface MethodInfo {
  name: string
  parameters: { name: string; type: string | null; hasDefault: boolean }[]
  returnType: string | null
  visibility: 'public' | 'protected' | 'private'
  isStatic: boolean
  declaringClass?: string // where reflection found it; absent for a docblock @method line
}

/** What completion knows of a class: methods (with return types), properties, constants and cases */
export interface ClassMembers {
  methods: MethodInfo[]
  properties: { name: string; type: string | null; readOnly: boolean; isStatic: boolean }[]
  constants: { name: string; kind: 'case' | 'constant'; value: string | null }[]
  ancestors: string[] // parent classes and interfaces: a model, a relation, a collection by them
}

export interface FunctionInfo {
  name: string
  parameters: { name: string; type: string | null; hasDefault: boolean }[]
  returnType: string | null
  isUserDefined: boolean
}

export interface FacadeInfo {
  name: string
  fullName: string
  accessorClass: string | null
}

export interface ModelPropertyInfo {
  name: string
  type: 'attribute' | 'relationship' | 'accessor'
  dataType?: string
  relationshipType?: string
  relatedModel?: string
}

// ============ Snippet Types ============

// ============ Release notes ============

export interface ReleaseChange {
  scope: string | null
  text: string
}

/** One release's notes, read from its GitHub release body */
export interface ReleaseNotes {
  version: string // without the v
  date: string | null // ISO
  highlights: string[]
  added: ReleaseChange[]
  improved: ReleaseChange[]
  fixed: ReleaseChange[]
  text: string | null // the body as written when it has none of the sections; null when empty
}

// ============ Snippets ============

/** Where a snippet lives: the project's .laradebug/snippets (in git) or the app's data */
export type SnippetScope = 'project' | 'global'

/** A snippet by name, never by path: main resolves and checks it */
export interface SnippetRef {
  scope: SnippetScope
  projectId?: string
  folder: string | null
  slug: string
}

export interface SnippetEntry extends SnippetRef {
  name: string
  firstLine: string
  fields: number
  unreadable?: boolean
}

export interface SnippetFolderEntry {
  scope: SnippetScope
  slug: string
  name: string
}

export interface SnippetListing {
  folders: SnippetFolderEntry[]
  snippets: SnippetEntry[]
}

// ============ Debugger Types ============

export interface DebuggerPayload {
  uuid: string
  payloads: Array<{
    type: string
    content: Record<string, unknown>
    origin?: {
      function_name?: string
      file?: string
      line_number?: number
      hostname?: string
    }
  }>
  meta?: {
    php_version?: string
    ray_package_version?: string
  }
}

export interface DebuggerEvent {
  id: string
  timestamp: string
  type: string
  content: unknown
  label?: string
  source?: 'ray' | 'laradumps'
  color?: string // the ray colour name (->red()), folded in by the store
  level?: 'error' | 'warning' | null
  // the line in the run's code, when the dump came from a run here (psysh's eval)
  line?: number
  seq?: number // set by the renderer's store: the row key (ids repeat across calls)
  paused?: 'continued' | 'stopped' // a ray()->pause() row once answered
  check?: { label: string; ok: boolean } // ds()->contains() / ->isJson(), folded onto the dump
  origin?: {
    file?: string
    line_number?: number
    function_name?: string
  }
}

// ============ Pail Types ============

export interface PailLogEntry {
  id: string
  timestamp: string
  level: 'debug' | 'info' | 'notice' | 'warning' | 'error' | 'critical' | 'alert' | 'emergency'
  message: string
  context?: Record<string, unknown>
  raw: string
  reporter?: 'ray' | 'laradumps' // forwarded by ray() / ds(), not tailed by Pail
}

// ============ Editor State Types ============

export interface EditorState {
  code: string
  projectId: string
}

// What a run came to, kept with its history entry so the History tab can say it without the result
export interface RunSummary {
  status: 'ok' | 'error'
  results: number // expression blocks
  queries: number
  requests: number
  warnings: number
  ms: number
  line?: string // the first line of the exception, parse error or stderr when status is error
}

export interface RunHistoryEntry {
  id: string
  runId: string
  source: RunSource
  code: string
  output: string
  outputFormat: string
  timestamp: string
  executionTime?: number
  summary?: RunSummary
  codeCut?: true // the stored code is the first 20,000 characters of what ran
}

// ============ Save File Types ============

export interface SaveFileOptions {
  title: string
  defaultPath: string
  filters: { name: string; extensions: string[] }[]
  content: string
}

export interface SaveFileResult {
  success: boolean
  filePath?: string
  error?: string
}

// ============ Settings Types ============

export interface AppSettings {
  // Debugger server settings
  rayAutoStart: boolean
  rayPort: number
  debuggerGracePeriod: number // in milliseconds, grace period for filtering events after execution

  // Execution settings
  defaultTimeout: number // in milliseconds
  resultMode: ResultMode // which expression results a run shows
  valueCapture: ValueCaptureSettings // how much of each result the runner keeps
  hideEmptyCaptures?: boolean // the capture column waits for its first row; missing counts as on

  // UI settings
  editorFontSize: number
  editorFontFamily: string
  editorLineHeight: number
  theme: 'dark' | 'light' | 'system' // system follows macOS (settingsStore.resolvedTheme)

  // External editor settings
  externalEditor: ExternalEditor
  externalEditorCustomCommand: string // Custom command when externalEditor is 'custom'

  // AI settings
  ai: AISettings

  // Feature flags
  featureFlags: FeatureFlags

  // Onboarding
  onboardingComplete: boolean
}

export interface FeatureFlags {
  databaseConnectionSwitcher: boolean
}

// ============ Service Status Types ============

export type ServiceStatus = 'running' | 'stopped' | 'unknown' | 'checking'

export interface EnvConfig {
  dbConnection: string | null
  dbHost: string | null
  dbPort: number | null
  cacheDriver: string | null
  redisHost: string | null
  redisPort: number | null
  queueConnection: string | null
}

export interface ServiceStatuses {
  nginx: ServiceStatus
  database: ServiceStatus
  queue: ServiceStatus
  cache: ServiceStatus
  lastChecked: string | null
}

export interface ServiceCheckResult {
  statuses: ServiceStatuses
  envConfig: EnvConfig
}

// ============ Modal Types ============

export type PanelType = 'output' | 'sql' | 'debugger' | 'pail' | 'http'

export interface OutputData {
  content: string
  format: OutputFormat
  expressionIndex?: number
  value?: ValueNode // the captured tree, when the block has one
}

export interface ModalInstance {
  id: string
  type: 'detail'
  panelType: PanelType
  data: SQLQuery | DebuggerEvent | PailLogEntry | HttpRequest | OutputData
  title: string
  index?: number // For SQL queries to show "#1", "#2" etc.
}

// ============ File Browser Types ============

export interface FileEntry {
  name: string
  path: string
  isDirectory: boolean
  children?: FileEntry[]
}

// Main asks the renderer to show the unsaved-changes dialog before the window closes
export interface CloseConfirmationRequest {
  count: number
  reason: 'close' | 'quit'
}

export interface FileReadResult {
  content: string
  encoding: string
  size: number
  editable: boolean // false when content is a placeholder (binary, too large, unreadable)
  missing?: true // the file does not exist (the other placeholders are files that do)
}

export interface FileWriteResult {
  success: boolean
  error?: string
}

export interface OpenFile {
  id: string
  path: string
  name: string
  content: string
  originalContent: string
  language: string
  isDirty: boolean
  readOnly?: boolean // content is a placeholder and must never be saved
  changedOnDisk?: boolean // disk differs from the tab and the tab has unsaved edits
  snippet?: SnippetRef // a snippet tab: read and written through the snippet IPC, not fs
}

// ============ AI Types ============

export type AIProvider = 'openai' | 'anthropic' | 'google' | 'ollama' | 'claude-code'

export interface AIModelInfo {
  id: string
  displayName?: string
}

export interface AIModelFetchResult {
  available: boolean
  models: AIModelInfo[]
  error?: string
  fromCache?: boolean
}

// Centralized model options per provider (used as fallback when dynamic fetch fails)
export const AI_MODEL_OPTIONS: Record<AIProvider, string[]> = {
  openai: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'gpt-3.5-turbo'],
  anthropic: [
    'claude-opus-4-5-20251101',
    'claude-sonnet-4-20250514',
    'claude-3-5-sonnet-20241022',
    'claude-3-5-haiku-20241022'
  ],
  google: [
    'gemini-2.5-pro',
    'gemini-2.5-flash',
    'gemini-2.0-flash',
    'gemini-1.5-pro',
    'gemini-1.5-flash'
  ],
  ollama: [
    'devstral',
    'deepseek-coder-v2',
    'deepseek-r1',
    'qwen2.5-coder',
    'llama3.2',
    'codellama',
    'mistral'
  ],
  'claude-code': ['sonnet', 'opus', 'haiku']
}

// Provider display labels
export const AI_PROVIDER_OPTIONS: { value: AIProvider; label: string }[] = [
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'google', label: 'Google Gemini' },
  { value: 'ollama', label: 'Ollama (Local)' },
  { value: 'claude-code', label: 'Claude Code (Subscription)' }
]

// Default fast models for autocomplete per provider (optimized for speed/cost)
export const AI_AUTOCOMPLETE_MODEL_DEFAULTS: Record<AIProvider, string> = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-20241022',
  google: 'gemini-2.0-flash',
  ollama: 'deepseek-coder-v2',
  'claude-code': ''
}

export interface AIMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  timestamp: string
  prompt?: string // what the model gets instead of `content` (a `/` action); the thread shows `content`
  attachments?: AIAttachment[]
  toolCalls?: AIToolCall[]
  meta?: { model: string; ms: number; tokens?: number } // an answer's footer, filled by the renderer when the turn ends
  scope?: 'database' // sent while the assistant was docked in the database drawer
  breakGlassUntil?: string // HH:MM, set by main when the project is in break glass
}

/** What a result row can point at: the captures its statement made (computed by the ledger) */
export interface RowChips {
  queries: number
  queryMs: number
  requests: number
  requestMs: number
  warnings: number
}

/** One thing attached to a message; main renders them into the message's context block */
export type AIAttachment =
  | { kind: 'code'; text: string; lines: number; hash: string }
  // one chip for every run since the last message: each entry full (with its result) or one line
  | {
      kind: 'runs'
      runs: { runId: string; full: boolean; line: string; result?: ExecutionResult }[]
    }
  | {
      kind: 'result'
      runId: string
      index: number
      block: RunBlock
      chips: RowChips
      queries: SQLQuery[]
      requests: HttpRequest[]
      json?: string // the bounded value, filled by the renderer at send time
    }
  | { kind: 'query'; runId: string; index: number; query: SQLQuery }
  | { kind: 'exception'; runId: string; exception: NormalizedException }
  // the lines selected in the editor: the part of the code the user means
  | { kind: 'selection'; text: string; from: number; to: number }
  // a table's shape: automatic from the open tab and its FK targets, or sticky from + table…
  | {
      kind: 'table'
      table: string
      columns: ColumnInfo[]
      foreignKeys: ForeignKeyInfo[]
      rowCount: number | null
      unchanged?: true
    }
  // sticky attachments already sent in this conversation go again as one line (`unchanged`) until they change
  | { kind: 'request'; request: HttpRequest; unchanged?: true }
  | { kind: 'warning'; runId: string; block: RunBlock }
  | {
      kind: 'file'
      path: string
      content: string
      lines: number
      totalLines: number
      unchanged?: true
    }
  | { kind: 'log'; entry: PailLogEntry }
  | { kind: 'dump'; event: DebuggerEvent; unchanged?: true }
  | {
      kind: 'earlierRuns'
      runs: { code: string; status: 'ok' | 'error'; summary: string; at: string }[]
    }
  // what the user did on migration cards after their tool call returned (Migrate, Roll back)
  | { kind: 'migrations'; lines: string[] }
  // from disk (the + menu's From disk…, or dropped on the composer): the name only, never the path
  | {
      kind: 'diskFile'
      name: string
      content: string
      lines: number
      totalLines: number
      language: string
      hash?: string // 12 hex of the bytes: the chip's identity (older saved threads have none)
    }
  // images and PDFs go to the model as content parts; a kept thread drops their `data`
  | {
      kind: 'image'
      name: string
      mediaType: ImageMediaType
      bytes: number
      data?: string
      hash?: string
    }
  | {
      kind: 'pdf'
      name: string
      bytes: number
      pages: number | null
      data?: string
      hash?: string
    }

export type ImageMediaType = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'

/** One file the user picked or dropped, read (or refused) in main */
export type DiskFileResult =
  | { path: string; ok: true; attachment: AIAttachment }
  | { path: string; ok: false; name: string; reason: string }

/** What the composer shows for one attachment */
export interface AttachmentChip {
  id: string
  attachment: AIAttachment
  label: string
  automatic: boolean // from the delta; × dismisses it for this message only
  sticky: boolean // stays until ×: file, request, log, dump
}

export type AIToolName =
  | 'read_file'
  | 'search_files'
  | 'execute_tinker'
  | 'get_context'
  | 'suggest_code_fix'
  | 'suggest_file_fix'

export interface AIToolCall {
  id: string
  name: AIToolName
  status: 'pending' | 'approved' | 'rejected' | 'executing' | 'completed' | 'error'
  arguments: Record<string, unknown>
  result?: unknown
  error?: string
  timestamp: string
}

export interface AIAutocompleteSettings {
  enabled: boolean
  triggerDelay: number // ms, 100-1000
  contextLines: number // 10-200
  model: string // Override main AI model for completions (empty = use provider default)
  maxTokens: number // 64-512
}

export type ProtectedFolder = 'documents' | 'downloads' | 'desktop' | 'pictures'
export type FolderAccessStatus = 'granted' | 'denied' | 'not_requested'

export interface ClaudeCodePermissions {
  modalShown: boolean
  status: Record<ProtectedFolder, FolderAccessStatus>
}

export interface AISettings {
  enabled: boolean
  provider: AIProvider
  openaiApiKey?: string
  anthropicApiKey?: string
  googleApiKey?: string
  ollamaBaseUrl: string
  model: string
  autocomplete: AIAutocompleteSettings
  // Custom base prompt for Laravel context (used in chat and autocomplete)
  basePrompt: string
  // macOS-only: tracks whether the Claude Code permissions modal has been shown
  // and the most recently observed TCC status for each protected folder.
  claudeCodePermissions: ClaudeCodePermissions
}

export interface AIStreamChunk {
  conversationId: string
  messageId: string
  delta: string
  done: boolean
  usage?: { tokens: number } // on the done chunk, when the provider reported it
}

// A tool that cannot continue until the user answers in the AI panel
export type ToolRequestKind = 'run' | 'permission' | 'write' | 'migration'

/** A write the model proposed, dry-run in a transaction and rolled back, waiting for the user */
export interface WriteRequest {
  sql: string
  table: string | null
  kind: 'update' | 'delete' | 'insert' | 'ddl'
  affected: number | null // rows the dry run changed; null when it failed
  dryRunMs: number
  error: string | null
  notDryRun: string | null // why the statement was not dry-run (a table that cannot roll back): Commit runs it blind
  production: string[] | null // why this database counts as production, when it does
  stageable: boolean // the statement can become pending edits in the table's tab
  breakGlass: boolean // break glass unlocked it: production, or DDL
}

/** One line of the break-glass log */
export interface BreakGlassEntry {
  at: string // ISO
  project: string // projectPath
  kind: 'start' | 'extend' | 'end' | 'expire' | 'write' | 'ddl' | 'migrate' | 'rollback'
  connection?: string | null
  database?: string | null
  sql?: string
  path?: string
  affected?: number | null
  ok?: boolean
  error?: string | null
  ms?: number
  conversationId?: string
  until?: number // on start and extend
}

/** A migration the model proposed, previewed with migrate --pretend, waiting for the user */
export interface MigrationRequest {
  description: string
  name: string // snake_case, e.g. add_last_seen_at_to_users
  source: string // the whole PHP file
  previous: string | null // the source of the proposal this one replaces, for the diff
  replacesFile: string | null // database/migrations/… written for the replaced proposal: Write overwrites it
  sql: string[] // the statements --pretend printed
  previewMs: number
  previewNote: string | null // why the preview is incomplete or was skipped
  production: string[] | null // why the database counts as production, when it does
  target: 'local' | 'ssh'
  driver: string | null // mysql, pgsql, sqlite…
  held: string | null // why the preview did not run on its own: it would run the migration's PHP
  context: DbToolContext // the connection it was proposed for: Migrate and Roll back use it
  breakGlass: boolean // proposed on production during break glass: Migrate is allowed there
}

/** What the card did with a pending proposal; main turns it into the model's text */
export type MigrationAnswer =
  | { outcome: 'written'; path: string }
  | { outcome: 'editing'; path: string }
  | { outcome: 'migrated'; path: string; ms: number }
  | { outcome: 'migrateFailed'; path: string; error: string; output: string }

export interface PretendResult {
  sql: string[]
  output: string
  ms: number
  note: string | null
  driver: string | null
  held: string | null // the preview did not run: running it would run more than Schema calls
}

export type MigrationRunResult =
  | { status: 'migrated' | 'rolledBack'; ms: number; output: string }
  | {
      status: 'changed'
      source: string
      sql: string[]
      previewNote: string | null
      held: string | null
    }
  | { status: 'failed'; error: string; output: string }
  | { status: 'refused'; reason: string }

/** A write the grid can show as pending edits: one table, literal values, rows by primary key */
export interface StagedWrite {
  table: string
  kind: 'update' | 'delete'
  keyColumn: string
  keys: (string | number)[]
  set: Record<string, string | number | boolean | null>
}

export interface ToolRequest {
  id: string
  conversationId: string
  kind: ToolRequestKind
  toolName: string
  input: Record<string, unknown>
  canAlwaysAllow: boolean // the SDK offered a rule that skips this prompt for the session
  description: string // "Run PHP in Tinker", "Edit app/Models/User.php"
  projectPath?: string // the project the conversation was about when the tool asked
  write?: WriteRequest // on a 'write' request
  migration?: MigrationRequest // on a 'migration' request
}

export type ToolAnswer =
  | { behavior: 'allow'; always?: boolean }
  | { behavior: 'deny'; message?: string } // what the model is told instead of "the user declined"
  | { behavior: 'commit' } // a write: run it for real
  | { behavior: 'stage' } // a write: the renderer put it in the grid as pending edits
  | { behavior: 'migration'; answer: MigrationAnswer } // a migration: the card wrote (and maybe ran) it

/** The deny message of *Edit first*: the user took the code to the editor and will run it */
export const EDIT_FIRST_MESSAGE =
  'The user is editing this code in their editor and will run it; wait for their next message.'

// Main settled a request on its own (Stop, timeout, a failed stream); the card goes away
export interface ToolRequestWithdrawn {
  id: string
  conversationId: string
  reason: string
}

export interface ToolActivityEvent {
  conversationId: string
  messageId: string
  toolCallId: string
  toolName: string
  phase: 'call' | 'result' | 'error'
  input?: Record<string, unknown>
  summary?: string // one line: "42 lines", "edited app/Models/User.php"
  // on result/error: denied by the user (or taken to the editor), blocked by the PreToolUse hook, or thrown
  outcome?: 'ok' | 'denied' | 'cancelled' | 'blocked' | 'error' | 'staged'
}

export type AIErrorKind =
  | 'auth'
  | 'billing'
  | 'model'
  | 'rate-limit'
  | 'network'
  | 'cancelled'
  | 'limit'
  | 'unknown'

export interface AIErrorInfo {
  kind: AIErrorKind
  message: string
  provider: AIProvider
  resetsAt?: number // epoch ms, when a rate limit says when it lifts
}

export interface AIStreamErrorEvent {
  conversationId: string
  error: AIErrorInfo
}

export interface AIConversation {
  id: string
  projectId: string
  messages: AIMessage[]
  createdAt: string
  updatedAt: string
}

// ============ Git Status Types ============

export type GitFileStatus =
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'untracked'
  | 'ignored'
  | 'conflicted'

export interface GitStatus {
  isGitRepo: boolean
  branch?: string
  ahead?: number
  behind?: number
  files: Record<string, GitFileStatus> // filepath -> status (serialized from Map)
}

// ============ File Watcher Types ============

export type FileWatchEventType = 'add' | 'addDir' | 'change' | 'unlink' | 'unlinkDir'

export interface FileWatchEvent {
  type: FileWatchEventType
  path: string
  isDirectory: boolean
}

// ============ Database Viewer Types ============

export interface TableInfo {
  name: string
  rowCount?: number // approximate; absent when the driver cannot say
  references?: string[] // the distinct tables its foreign keys point at
  timestamps?: ('created_at' | 'updated_at')[]
}

/** The drawer's connection, as the model's database tools receive it over IPC */
export interface DbToolContext {
  projectPath: string
  ssh?: SshSettings
  connection?: string
  database?: string
}

/** One table as the model (and a schema chip) sees it */
export interface TableDescription {
  table: string
  columns: ColumnInfo[]
  foreignKeys: ForeignKeyInfo[]
  rowCount: number | null
  timestamps: string[]
}

/** One answer of the SQL tab's ask line */
export interface SqlProposal {
  ask: string
  explanation: string
  sql: string | null // null: the model answered without a query
  at: string
}

export interface ProposeSqlRequest {
  sql: string
  ask: string
  tables: TableDescription[]
  earlier: { ask: string; sql: string | null }[]
  driver: string
}

export type ProposeSqlReply = { explanation: string; sql: string | null } | { error: string }

/** A bounded read for the model: at most `limit` rows, cells cut at 200 chars */
export interface ModelQueryResult {
  columns: string[]
  rows: Record<string, unknown>[]
  total: number // rows returned (the cut hides how many more there were)
  truncated: boolean
  ms: number
}

export interface ColumnInfo {
  name: string
  type: string
  nullable: boolean
  default: string | null
  isPrimary: boolean
}

export interface ForeignKeyInfo {
  column: string
  referencedTable: string
  referencedColumn: string
}

/** The labels of a page's foreign-key values: the referenced rows' name-like column */
export interface FkLabelRequest {
  table: string
  keyColumn: string
  ids: (string | number)[]
}

export type ColumnCategory =
  | 'text'
  | 'integer'
  | 'decimal'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'time'
  | 'enum'
  | 'json'
  | 'binary'
  | 'uuid'
  | 'unknown'

export interface ParsedColumnType {
  category: ColumnCategory
  maxLength?: number
  precision?: number
  scale?: number
  enumValues?: string[]
  unsigned?: boolean
  raw: string
}

export interface ConnectionInfo {
  driver: 'mysql' | 'pgsql' | 'sqlite' | 'sqlsrv'
  database: string
}

export interface AvailableConnection {
  name: string
  driver: string
  database: string
  connection: string
  isLaravelConnection: boolean
}

export interface AvailableConnectionsResult {
  default: string
  connections: AvailableConnection[]
}

export type FilterOperator =
  | '='
  | '!='
  | 'like'
  | '>'
  | '<'
  | '>='
  | '<='
  | 'is null'
  | 'is not null'
  | 'in' // comma-separated values; set by Stage in grid

export interface FilterCondition {
  column: string
  operator: FilterOperator
  value?: string
}

export interface QueryOptions {
  page: number
  perPage: number
  orderBy: string
  orderDir: 'asc' | 'desc'
  filters?: FilterCondition[]
}

export interface DbQueryResult {
  columns: string[]
  rows: Record<string, unknown>[]
  total: number
  page: number
  perPage: number
  executionTime: number
  sql: string
}

// ============ Activity Timeline Types ============

export interface ActivityTimelineEntry {
  tableName: string
  recordId: number | string
  eventType: 'created' | 'updated'
  timestamp: string // ISO datetime string
}

/** Export CSV: every matching row of a table (filters + sort), or a query's rows, up to 10,000 */
export type ExportRequest =
  | { table: string; filters: FilterCondition[]; orderBy: string; orderDir: 'asc' | 'desc' }
  | { columns: string[]; rows: Record<string, unknown>[] } // a SQL tab's rows, as shown — never run again

export interface ExportResult {
  path: string | null // null when the save dialog was cancelled
  rows: number
  capped: boolean
}

/** One batch of the Activity tab: a few tables, the range, a runId the renderer made for cancel */
export interface ActivityBatchRequest {
  runId: string
  tables: string[]
  amount: number
  unit: 'seconds' | 'minutes' | 'hours' | 'days'
}

export interface ActivityBatchResult {
  entries: ActivityTimelineEntry[]
  skipped: { table: string; reason: 'slow' | 'error'; message?: string }[]
  /** Tables that hit the 50-per-event cap */
  limited: string[]
}

// ============ Database Editing Types ============

export type PrimaryKeyValue = Record<string, unknown>

export interface CellEdit {
  column: string
  originalValue: unknown
  newValue: unknown
  isNull: boolean
}

export interface PendingUpdate {
  type: 'update'
  primaryKey: PrimaryKeyValue
  edits: Record<string, CellEdit>
}

export interface PendingInsert {
  type: 'insert'
  tempId: string
  values: Record<string, unknown>
}

export interface PendingDelete {
  type: 'delete'
  primaryKey: PrimaryKeyValue
}

export interface DatabaseCommitPayload {
  table: string
  inserts: Array<{ values: Record<string, unknown> }>
  updates: Array<{ primaryKey: PrimaryKeyValue; changes: Record<string, unknown> }>
  deletes: Array<{ primaryKey: PrimaryKeyValue }>
}

export interface DatabaseCommitResult {
  success: boolean
  insertedCount: number
  updatedCount: number
  deletedCount: number
  errors: string[]
  executionTime: number
}

// ============ External Editor Types ============

export type ExternalEditor =
  | 'vscode'
  | 'phpstorm'
  | 'sublime'
  | 'atom'
  | 'zed'
  | 'cursor'
  | 'custom'

export interface ExternalEditorOption {
  value: ExternalEditor
  label: string
  command: string // Shell command to open file
}

export const EXTERNAL_EDITOR_OPTIONS: ExternalEditorOption[] = [
  { value: 'vscode', label: 'VS Code', command: 'code' },
  { value: 'cursor', label: 'Cursor', command: 'cursor' },
  { value: 'phpstorm', label: 'PhpStorm', command: 'phpstorm' },
  { value: 'zed', label: 'Zed', command: 'zed' },
  { value: 'sublime', label: 'Sublime Text', command: 'subl' },
  { value: 'atom', label: 'Atom', command: 'atom' },
  { value: 'custom', label: 'Custom', command: '' }
]

// ============ Assistant threads ============

/** A tool call in the assistant's activity rows */
export interface ToolActivityRow {
  toolCallId: string
  toolName: string
  input?: Record<string, unknown>
  summary?: string
  status: 'calling' | 'completed' | 'error'
  outcome?: ToolActivityEvent['outcome'] // what main said happened, on the result phase
  at: number // when the call was seen
  doneAt?: number
}

export interface RunRecord {
  runId: string
  code: string
  result: ExecutionResult
}

export interface MigrationCardState {
  id: string // the tool call id
  conversationId: string
  projectPath: string
  request: MigrationRequest
  state: 'pending' | 'written' | 'migrated' | 'rolledBack' | 'denied' | 'replaced' | 'expired'
  path: string | null
  busy: boolean
  result: string | null // the last action's line, e.g. "migrated in 12 ms"
  error: string | null
  output: string | null
}

/** One assistant thread as it is kept on disk, per project */
export interface SavedConversation {
  id: string
  projectId: string
  title: string // first line of the first user message, 60 chars
  createdAt: string
  updatedAt: string
  messages: AIMessage[]
  toolActivity: Record<string, ToolActivityRow[]>
  runs: Record<string, RunRecord[]>
  migrations: Record<string, MigrationCardState>
  migrationsByMessage: Record<string, string[]>
  toolGroupOpen: Record<string, boolean>
  claudeCodeSession: string | null // filled by main, never by the renderer
}

/** A row of the History list */
export interface ConversationSummary {
  id: string
  title: string
  updatedAt: string
  messages: number
}
