/**
 * Shared type definitions used across main, preload, and renderer processes
 * This is the single source of truth for all type definitions
 */

// ============ Output Formats ============

export type OutputFormat = 'plain' | 'json' | 'xml' | 'html' | 'php-dump' | 'csv' | 'sql'

// ============ SQL Types ============

export interface SQLQuery {
  query: string
  bindings: unknown[]
  time: number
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
}

// ============ Execution Types ============

export interface ExecutionResult {
  success: boolean
  output: string
  error?: string
  executionTime: number
  outputFormat: OutputFormat
  sqlQueries: SQLQuery[]
  httpRequests: HttpRequest[]
}

// ============ Project Types ============

export interface Project {
  id: string
  name: string
  path: string
  laravelVersion?: string
  phpVersion?: string
  lastOpened: string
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

export interface Snippet {
  id: number
  title: string
  code: string
  tags: string[]
  createdAt: string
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
}

// ============ Editor State Types ============

export interface EditorState {
  code: string
  projectId: string
}

export interface RunHistoryEntry {
  id: string
  code: string
  output: string
  outputFormat: string
  timestamp: string
  executionTime?: number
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

  // Execution settings
  defaultTimeout: number // in milliseconds

  // UI settings
  editorFontSize: number
  editorFontFamily: string
  editorLineHeight: number
  theme: 'dark' | 'light'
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
}

export interface ModalInstance {
  id: string
  type: 'detail' | 'search'
  panelType: PanelType
  data: SQLQuery | DebuggerEvent | PailLogEntry | HttpRequest | OutputData
  title: string
  index?: number // For SQL queries to show "#1", "#2" etc.
}

export interface SearchModalData {
  panelType: PanelType
  title: string
  items: Array<SQLQuery | DebuggerEvent | PailLogEntry | HttpRequest>
}

// ============ File Browser Types ============

export interface FileEntry {
  name: string
  path: string
  isDirectory: boolean
  children?: FileEntry[]
}

export interface FileReadResult {
  content: string
  encoding: string
  size: number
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
}
