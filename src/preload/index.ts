import { contextBridge, ipcRenderer, webUtils } from 'electron'

// Import all types from shared module
import type {
  DiskFileResult,
  ModelPropertyInfo,
  SaveFileOptions,
  CloseConfirmationRequest,
  ResultMode,
  AIErrorKind,
  AIStreamErrorEvent,
  ToolRequest,
  ToolRequestWithdrawn,
  ToolAnswer,
  ToolActivityEvent,
  ValidationResult,
  Project,
  ExecutionResult,
  ClassInfo,
  ClassMembers,
  FunctionInfo,
  FacadeInfo,
  DebuggerEvent,
  PailLogEntry,
  EditorState,
  MosaicLayout,
  DatabaseLayout,
  FkLabelRequest,
  DebuggerStatus,
  RunHistoryEntry,
  AppSettings,
  ServiceCheckResult,
  FileEntry,
  FileReadResult,
  FileWriteResult,
  AIMessage,
  DbToolContext,
  ProposeSqlRequest,
  ProposeSqlReply,
  AIStreamChunk,
  GitStatus,
  GitFileStatus,
  FileWatchEvent,
  TableInfo,
  ColumnInfo,
  ConnectionInfo,
  QueryOptions,
  DbQueryResult,
  ActivityBatchRequest,
  ActivityBatchResult,
  ExportRequest,
  ExportResult,
  DockerSettings,
  DockerDetectionResult,
  DetectedPhp,
  SshSettings,
  SshConfig,
  ProductionSettings,
  MigrationRunResult,
  PretendResult,
  BreakGlassEntry,
  ConversationSummary,
  SavedConversation,
  SshTestResult,
  DatabaseCommitPayload,
  DatabaseCommitResult,
  ForeignKeyInfo,
  AvailableConnectionsResult,
  AIProvider,
  AIModelFetchResult,
  ProtectedFolder,
  FolderAccessStatus,
  RelationLoadInput,
  ProjectInfo,
  ValueNode,
  SnippetRef,
  SnippetScope,
  SnippetListing,
  ReleaseNotes
} from '../shared/types'

// Re-export all types for consumers of this module
export type {
  ModelPropertyInfo,
  SaveFileOptions,
  ValidationResult,
  Project,
  ExecutionResult,
  ClassInfo,
  MethodInfo,
  ClassMembers,
  FunctionInfo,
  FacadeInfo,
  DebuggerEvent,
  PailLogEntry,
  EditorState,
  MosaicLayout,
  DatabaseLayout,
  FkLabelRequest,
  DebuggerStatus,
  RunHistoryEntry,
  AppSettings,
  ServiceCheckResult,
  FileEntry,
  FileReadResult,
  FileWriteResult,
  AIMessage,
  AIStreamChunk,
  GitStatus,
  GitFileStatus,
  FileWatchEvent,
  TableInfo,
  ColumnInfo,
  ConnectionInfo,
  QueryOptions,
  DbQueryResult,
  ActivityBatchRequest,
  ActivityBatchResult,
  ExportRequest,
  ExportResult,
  DockerSettings,
  DockerDetectionResult,
  DetectedPhp,
  SshSettings,
  SshConfig,
  ProductionSettings,
  MigrationRunResult,
  PretendResult,
  BreakGlassEntry,
  ConversationSummary,
  SavedConversation,
  SshTestResult,
  DatabaseCommitPayload,
  DatabaseCommitResult,
  ForeignKeyInfo,
  AvailableConnectionsResult,
  AIProvider,
  AIModelFetchResult,
  ProtectedFolder,
  FolderAccessStatus
} from '../shared/types'

export interface PermissionsSnapshot {
  modalShown: boolean
  status: Record<ProtectedFolder, FolderAccessStatus>
  paths: Record<ProtectedFolder, string>
}

export interface AppInfo {
  name: string
  version: string
  electronVersion: string
  chromeVersion: string
  nodeVersion: string
}

export interface SshConfigHost {
  name: string
  hostname?: string
  user?: string
  port?: number
  identityFile?: string
}

export interface ElectronAPI {
  // Platform (sync, host OS)
  platform: NodeJS.Platform

  // App Info
  getAppInfo: () => Promise<AppInfo>

  // Dialog
  selectDirectory: () => Promise<string | null>
  // files for the assistant: picked (read in main) or dropped (resolved here, never a path from the page)
  pickAndReadAttachments: () => Promise<DiskFileResult[]>
  readDroppedFiles: (files: File[]) => Promise<DiskFileResult[]>
  selectFile: (options?: { title?: string; showHiddenFiles?: boolean }) => Promise<string | null>
  saveFile: (
    options: SaveFileOptions
  ) => Promise<{ success: boolean; filePath?: string; error?: string }>

  // Project Management
  validateProject: (path: string) => Promise<ValidationResult>
  getRecentProjects: () => Promise<Project[]>
  addProject: (project: Project) => Promise<Project>
  removeProject: (id: string) => Promise<void>
  getProjectById: (id: string) => Promise<Project | null>
  getProjectByPath: (path: string) => Promise<Project | null>
  projectExists: (id: string) => Promise<boolean>
  projectIcon: (id: string) => Promise<string | null>
  markProjectOpened: (id: string) => Promise<string>
  setProjectVersions: (id: string, v: { php?: string; laravel?: string }) => Promise<void>
  gitBranch: (projectPath: string) => Promise<string | null>
  getPathForFile: (file: File) => string
  updateProjectDocker: (projectId: string, docker: DockerSettings | undefined) => Promise<void>
  getProjectEnv: (projectPath: string) => Promise<{ env: string }>
  checkDebuggerInstalled: (projectPath: string) => Promise<boolean>

  // SSH Remote
  getSshConfigHosts: () => Promise<SshConfigHost[]>
  updateProjectSshConfigs: (projectId: string, configs: SshConfig[] | undefined) => Promise<void>
  updateProjectProduction: (projectId: string, production: ProductionSettings) => Promise<void>
  migrationWrite: (req: {
    conversationId: string
    ctx: DbToolContext
    name: string
    source: string
    replaces: string | null
  }) => Promise<string>
  migrationMigrate: (
    ctx: DbToolContext,
    path: string,
    previewed: string
  ) => Promise<MigrationRunResult>
  migrationRollback: (ctx: DbToolContext, path: string) => Promise<MigrationRunResult>
  migrationPreview: (ctx: DbToolContext, source: string) => Promise<PretendResult>
  testSshConnection: (ssh: SshSettings) => Promise<SshTestResult>
  // Docker Detection
  detectDocker: (projectPath: string) => Promise<DockerDetectionResult>
  testDockerConnection: (
    projectPath: string,
    dockerSettings?: DockerSettings
  ) => Promise<{
    success: boolean
    phpVersion?: string
    laravelVersion?: string
    error?: string
  }>

  // PHP Discovery
  discoverPhpVersions: () => Promise<DetectedPhp[]>

  // Service Status
  checkServiceStatus: (
    projectPath: string,
    sshSettings?: SshSettings
  ) => Promise<ServiceCheckResult>

  // Tinker Execution
  startSession: (projectPath: string) => Promise<string>
  executeCode: (
    sessionId: string,
    code: string,
    options?: {
      interceptHttp?: boolean
      interceptSql?: boolean
      executionId?: string
      sshSettings?: SshSettings
      enableDebugger?: boolean
      resultMode?: ResultMode
    }
  ) => Promise<ExecutionResult>
  stopSession: (sessionId: string) => Promise<void>
  loadRelation: (
    projectPath: string,
    input: RelationLoadInput,
    sshSettings?: SshSettings
  ) => Promise<ValueNode | null>
  projectInfo: (projectPath: string, sshSettings?: SshSettings) => Promise<ProjectInfo>
  cancelExecution: (sessionId: string) => Promise<boolean>

  // Autocomplete
  getProjectClasses: (projectPath: string) => Promise<ClassInfo[]>
  getClassMembers: (className: string, projectPath: string) => Promise<ClassMembers>
  getStringKeys: (
    kind: 'config' | 'route' | 'env' | 'table',
    projectPath: string
  ) => Promise<string[]>
  getProjectFunctions: (projectPath: string) => Promise<FunctionInfo[]>
  getProjectFacades: (projectPath: string) => Promise<FacadeInfo[]>
  getModelProperties: (modelClass: string, projectPath: string) => Promise<ModelPropertyInfo[]>

  // Menu Events
  onMenuOpenProject: (callback: () => void) => () => void
  onMenuCloseTab: (callback: () => void) => () => void
  onMenuNextTab: (callback: () => void) => () => void
  onMenuPrevTab: (callback: () => void) => () => void
  onMenuExecute: (callback: () => void) => () => void
  onMenuClearOutput: (callback: () => void) => () => void
  onMenuClearAllPanels: (callback: () => void) => () => void
  onMenuSave: (callback: () => void) => () => void
  snippetsList: (scope: SnippetScope, projectId?: string) => Promise<SnippetListing>
  snippetsRead: (ref: SnippetRef) => Promise<string>
  snippetsWrite: (ref: SnippetRef, code: string, create?: boolean) => Promise<void>
  snippetsRename: (ref: SnippetRef, slug: string) => Promise<SnippetRef>
  snippetsMove: (ref: SnippetRef, folder: string | null) => Promise<SnippetRef>
  snippetsCopy: (
    ref: SnippetRef,
    toScope: SnippetScope,
    projectId?: string,
    folder?: string | null
  ) => Promise<SnippetRef>
  snippetsCreateFolder: (scope: SnippetScope, slug: string, projectId?: string) => Promise<void>
  snippetsRenameFolder: (
    scope: SnippetScope,
    slug: string,
    newSlug: string,
    projectId?: string
  ) => Promise<void>
  snippetsTrash: (
    target: SnippetRef | { scope: SnippetScope; projectId?: string; folder: string }
  ) => Promise<void>
  snippetsReveal: (ref: SnippetRef) => Promise<void>
  onSnippetsConverted: (callback: (count: number) => void) => () => void
  onMenuSearchSnippets: (callback: () => void) => () => void
  onMenuSearchFiles: (callback: () => void) => () => void
  onMenuSwitchProject: (callback: () => void) => () => void
  onMenuShowShortcuts: (callback: () => void) => () => void
  onMenuFocusEditor: (callback: () => void) => () => void
  onMenuFocusOutput: (callback: () => void) => () => void
  onMenuDatabase: (callback: (action: 'toggle' | 'findTable' | 'newSql') => void) => () => void
  onMenuAssistant: (callback: (action: 'toggle') => void) => () => void
  onMenuAutoLayout: (callback: () => void) => () => void
  onMenuCommandPalette: (callback: () => void) => () => void

  // Debugger Server
  debuggerStart: (port?: number) => Promise<{ success: boolean; error?: string }>
  debuggerStop: () => Promise<{ success: boolean; error?: string }>
  debuggerReleaseLock: (name: string, stop: boolean) => Promise<void>
  debuggerStatus: () => Promise<DebuggerStatus>
  onDebuggerEvent: (callback: (event: DebuggerEvent) => void) => () => void
  onDebuggerPortConflict: (callback: (data: { port: number }) => void) => () => void

  // Pail (Laravel log tailing)
  pailStart: (
    projectPath: string,
    sshSettings?: SshSettings
  ) => Promise<{ success: boolean; error?: string }>
  pailStop: (projectPath: string) => Promise<{ success: boolean }>
  pailStatus: (projectPath: string) => Promise<{ isRunning: boolean }>
  onPailLog: (callback: (projectPath: string, entry: PailLogEntry) => void) => () => void
  onPailStopped: (callback: (projectPath: string) => void) => () => void
  onPailError: (callback: (projectPath: string, message: string) => void) => () => void

  // SSH Tunnel
  sshTunnelOpen: (
    sshSettings: SshSettings,
    ports: number[]
  ) => Promise<{ success: boolean; error?: string }>
  sshTunnelClose: (sshSettings: SshSettings) => Promise<void>
  sshTunnelStatus: (sshSettings: SshSettings) => Promise<{ isOpen: boolean }>

  // Editor State & History
  getEditorState: (projectId: string) => Promise<EditorState | null>
  saveEditorState: (projectId: string, code: string) => Promise<void>
  getLayout: (projectId: string) => Promise<MosaicLayout | null>
  saveLayout: (projectId: string, layout: MosaicLayout) => Promise<void>
  getDatabaseLayout: (projectId: string) => Promise<DatabaseLayout | null>
  saveDatabaseLayout: (projectId: string, layout: DatabaseLayout) => Promise<void>
  getRunHistory: (projectId: string) => Promise<RunHistoryEntry[]>
  addRunHistory: (
    projectId: string,
    entry: Omit<RunHistoryEntry, 'id' | 'timestamp'>
  ) => Promise<RunHistoryEntry>
  clearRunHistory: (projectId: string) => Promise<void>
  formatPhpCode: (code: string) => Promise<{ success: boolean; code: string; error?: string }>

  // Settings
  getSettings: () => Promise<AppSettings>
  getSetting: <K extends keyof AppSettings>(key: K) => Promise<AppSettings[K]>
  setSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>
  updateSettings: (updates: Partial<AppSettings>) => Promise<void>
  resetSettings: () => Promise<void>

  // Menu Events for Settings
  onMenuShowSettings: (callback: () => void) => () => void
  onMenuShowAbout: (callback: () => void) => () => void

  // File System Operations
  readDirectory: (dirPath: string) => Promise<FileEntry[]>
  readFile: (filePath: string) => Promise<FileReadResult>
  writeFile: (filePath: string, content: string) => Promise<FileWriteResult>
  deleteFile: (filePath: string) => Promise<{ success: boolean; error?: string }>
  renameFile: (oldPath: string, newPath: string) => Promise<{ success: boolean; error?: string }>
  createFile: (filePath: string, content?: string) => Promise<{ success: boolean; error?: string }>
  createFolder: (folderPath: string) => Promise<{ success: boolean; error?: string }>
  showInFinder: (filePath: string) => Promise<{ success: boolean }>
  openInExternalEditor: (filePath: string) => Promise<{ success: boolean; error?: string }>
  searchFiles: (baseDir: string, query: string) => Promise<{ name: string; path: string }[]>

  // File Watcher
  watcherStart: (projectPath: string) => Promise<{ success: boolean; error?: string }>
  watcherStop: (projectPath: string) => Promise<{ success: boolean }>
  watcherStatus: (projectPath: string) => Promise<{ isWatching: boolean }>
  onWatcherFileChange: (
    callback: (projectPath: string, event: FileWatchEvent) => void
  ) => () => void
  onWatcherError: (callback: (projectPath: string, error: string) => void) => () => void

  // Git Integration
  gitInitialize: (projectPath: string) => Promise<GitStatus>
  gitGetStatus: (projectPath: string) => Promise<GitStatus>
  gitRefreshStatus: (projectPath: string) => Promise<GitStatus>
  gitIsIgnored: (projectPath: string, filePath: string) => Promise<boolean>
  gitGetFileStatus: (projectPath: string, filePath: string) => Promise<GitFileStatus | undefined>
  gitGetIgnoredFiles: (
    projectPath: string,
    filePaths: string[]
  ) => Promise<Record<string, GitFileStatus>>
  gitCleanup: (projectPath: string) => Promise<{ success: boolean }>
  onGitStatusChanged: (callback: (projectPath: string, status: GitStatus) => void) => () => void

  // Database Viewer
  databaseGetAvailableConnections: (
    projectPath: string,
    sshSettings?: SshSettings
  ) => Promise<AvailableConnectionsResult>
  databaseGetConnectionInfo: (
    projectPath: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => Promise<ConnectionInfo>
  databaseGetTables: (
    projectPath: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => Promise<TableInfo[]>
  databaseGetColumns: (
    projectPath: string,
    table: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => Promise<ColumnInfo[]>
  databaseGetForeignKeys: (
    projectPath: string,
    table: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => Promise<ForeignKeyInfo[]>
  databaseGetFkLabels: (
    projectPath: string,
    requests: FkLabelRequest[],
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => Promise<Record<string, string>[]>
  databaseExplain: (
    projectPath: string,
    sql: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => Promise<DbQueryResult>
  databaseGetData: (
    projectPath: string,
    table: string,
    options: QueryOptions,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => Promise<DbQueryResult>
  databaseExecuteRaw: (
    projectPath: string,
    sql: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => Promise<DbQueryResult>
  databaseActivityBatch: (
    projectPath: string,
    request: ActivityBatchRequest,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => Promise<ActivityBatchResult>
  databaseCancel: (runId: string) => Promise<boolean>
  databaseExportCsv: (
    projectPath: string,
    request: ExportRequest,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => Promise<ExportResult>
  databaseCommitChanges: (
    projectPath: string,
    payload: DatabaseCommitPayload,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => Promise<DatabaseCommitResult>

  // Window State
  isFullscreen: () => Promise<boolean>
  setUnsavedCount: (count: number) => Promise<void>
  onConfirmClose: (callback: (request: CloseConfirmationRequest) => void) => () => void
  answerCloseConfirmation: (discard: boolean) => Promise<void>
  onFullscreenChange: (callback: (isFullscreen: boolean) => void) => () => void

  // AI Assistant
  aiSendMessage: (
    conversationId: string,
    messages: AIMessage[],
    projectPath?: string,
    database?: DbToolContext
  ) => Promise<void>
  aiProposeSql: (request: ProposeSqlRequest) => Promise<ProposeSqlReply>
  aiCancelStream: (conversationId: string) => void
  aiClearConversation: (conversationId: string) => Promise<void>
  aiTestConnection: () => Promise<{ success: boolean; error?: string; kind?: AIErrorKind }>
  aiChat: (
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  ) => Promise<{ content?: string; error?: string }>
  aiResolveToolResult: (toolCallId: string, result: ExecutionResult) => Promise<void>
  aiAnswerToolRequest: (id: string, answer: ToolAnswer) => Promise<void>
  aiOpenClaudeLogin: () => Promise<{ opened: boolean; command: string }>
  aiGetCompletion: (request: {
    code: string
    cursorOffset: number
    language: string
    contextLines: number
    maxTokens: number
  }) => Promise<{ text: string } | null>
  aiGetModels: (provider: AIProvider, forceRefresh?: boolean) => Promise<AIModelFetchResult>
  aiGetOllamaModels: () => Promise<{ available: boolean; models: string[]; error?: string }>
  aiCheckOllamaStatus: () => Promise<{ running: boolean }>
  aiCheckClaudeCodeStatus: () => Promise<{ installed: boolean; authenticated: boolean }>
  onAIStreamChunk: (callback: (chunk: AIStreamChunk) => void) => () => void
  onAIStreamError: (callback: (error: AIStreamErrorEvent) => void) => () => void
  onAIToolRequest: (callback: (request: ToolRequest) => void) => () => void
  onAIToolRequestWithdrawn: (callback: (event: ToolRequestWithdrawn) => void) => () => void
  onAIToolActivity: (callback: (activity: ToolActivityEvent) => void) => () => void
  onAIModelDeprecated: (callback: (data: { model: string; provider: string }) => void) => () => void

  // Permissions (macOS TCC pre-flight for Claude Code)
  permissionsGetStatus: () => Promise<PermissionsSnapshot>
  permissionsRequest: (folder: ProtectedFolder) => Promise<FolderAccessStatus>
  permissionsMarkModalShown: () => Promise<void>
  permissionsOpenSystemSettings: () => Promise<void>

  // Updates
  updateCheck: () => Promise<UpdateStatus>
  updateDownload: () => Promise<void>
  updateInstall: () => void
  updateGetStatus: () => Promise<UpdateStatus>
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => () => void
  breakGlassStart: (projectPath: string, minutes: number, typedName: string) => Promise<number>
  breakGlassExtend: (projectPath: string) => Promise<number>
  breakGlassEnd: (projectPath: string) => Promise<void>
  breakGlassStatus: () => Promise<Record<string, number>>
  breakGlassLog: (projectPath: string) => Promise<BreakGlassEntry[]>
  onBreakGlassChanged: (
    callback: (change: { projectPath: string; until: number | null }) => void
  ) => () => void
  onBreakGlassLogFailed: (callback: (message: string) => void) => () => void
  conversationsList: (projectId: string) => Promise<ConversationSummary[]>
  conversationsLoad: (projectId: string, id: string) => Promise<SavedConversation | null>
  conversationsSave: (conversation: SavedConversation) => Promise<void>
  conversationsRemove: (projectId: string, id: string) => Promise<void>
  conversationsRemoveAll: (projectId: string) => Promise<void>
}

export interface UpdateStatus {
  state:
    | 'idle'
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'error'
  info?: {
    version: string
    releaseDate?: string
    releaseNotes?: string | { version: string; note: string | null }[]
  }
  progress?: {
    percent: number
    bytesPerSecond: number
    total: number
    transferred: number
  }
  error?: string
  releases?: ReleaseNotes[]
}

// Expose the API to the renderer process
const electronAPI: ElectronAPI = {
  // Platform (sync, host OS)
  platform: process.platform,

  // App Info
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),

  // Dialog
  selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),
  pickAndReadAttachments: () => ipcRenderer.invoke('ai:pickAndReadAttachments'),
  readDroppedFiles: (files) =>
    ipcRenderer.invoke(
      'ai:readDroppedFiles',
      files.map((f) => webUtils.getPathForFile(f)).filter((p) => p !== '')
    ),
  selectFile: (options) => ipcRenderer.invoke('dialog:selectFile', options),
  saveFile: (options) => ipcRenderer.invoke('dialog:saveFile', options),

  // Project Management
  validateProject: (path) => ipcRenderer.invoke('project:validate', path),
  getRecentProjects: () => ipcRenderer.invoke('project:getRecent'),
  addProject: (project) => ipcRenderer.invoke('project:add', project),
  removeProject: (id) => ipcRenderer.invoke('project:remove', id),
  getProjectById: (id) => ipcRenderer.invoke('project:getById', id),
  getProjectByPath: (path) => ipcRenderer.invoke('project:getByPath', path),
  projectExists: (id) => ipcRenderer.invoke('project:exists', id),
  projectIcon: (id) => ipcRenderer.invoke('project:icon', id),
  markProjectOpened: (id) => ipcRenderer.invoke('project:markOpened', id),
  setProjectVersions: (id, v) => ipcRenderer.invoke('project:setVersions', id, v),
  gitBranch: (projectPath) => ipcRenderer.invoke('git:branch', projectPath),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  updateProjectDocker: (projectId, docker) =>
    ipcRenderer.invoke('project:updateDocker', projectId, docker),
  getProjectEnv: (projectPath) => ipcRenderer.invoke('project:getEnv', projectPath),
  checkDebuggerInstalled: (projectPath) => ipcRenderer.invoke('project:checkRay', projectPath),

  // SSH Remote
  getSshConfigHosts: () => ipcRenderer.invoke('ssh:getConfigHosts'),
  updateProjectSshConfigs: (projectId, configs) =>
    ipcRenderer.invoke('project:updateSshConfigs', projectId, configs),
  updateProjectProduction: (projectId, production) =>
    ipcRenderer.invoke('project:updateProduction', projectId, production),
  migrationWrite: (req) => ipcRenderer.invoke('migration:write', req),
  migrationMigrate: (ctx, path, previewed) =>
    ipcRenderer.invoke('migration:migrate', ctx, path, previewed),
  migrationRollback: (ctx, path) => ipcRenderer.invoke('migration:rollback', ctx, path),
  migrationPreview: (ctx, source) => ipcRenderer.invoke('migration:preview', ctx, source),
  testSshConnection: (ssh) => ipcRenderer.invoke('ssh:testConnection', ssh),

  // Docker Detection
  detectDocker: (projectPath) => ipcRenderer.invoke('docker:detect', projectPath),
  testDockerConnection: (projectPath, dockerSettings) =>
    ipcRenderer.invoke('docker:testConnection', projectPath, dockerSettings),

  // PHP Discovery
  discoverPhpVersions: () => ipcRenderer.invoke('php:discoverVersions'),

  // Service Status
  checkServiceStatus: (projectPath, sshSettings?) =>
    ipcRenderer.invoke('status:checkAll', projectPath, sshSettings),

  // Tinker Execution
  startSession: (projectPath) => ipcRenderer.invoke('tinker:start', projectPath),
  executeCode: (sessionId, code, options) =>
    ipcRenderer.invoke('tinker:execute', sessionId, code, options),
  stopSession: (sessionId) => ipcRenderer.invoke('tinker:stop', sessionId),
  loadRelation: (projectPath, input, sshSettings) =>
    ipcRenderer.invoke('tinker:loadRelation', projectPath, input, sshSettings),
  projectInfo: (projectPath, sshSettings) =>
    ipcRenderer.invoke('tinker:projectInfo', projectPath, sshSettings),
  cancelExecution: (sessionId) => ipcRenderer.invoke('tinker:cancel', sessionId),

  // Autocomplete
  getProjectClasses: (projectPath) => ipcRenderer.invoke('autocomplete:classes', projectPath),
  getClassMembers: (className, projectPath) =>
    ipcRenderer.invoke('autocomplete:members', className, projectPath),
  getStringKeys: (kind, projectPath) => ipcRenderer.invoke('autocomplete:keys', kind, projectPath),
  getProjectFunctions: (projectPath) => ipcRenderer.invoke('autocomplete:functions', projectPath),
  getProjectFacades: (projectPath) => ipcRenderer.invoke('autocomplete:facades', projectPath),
  getModelProperties: (modelClass, projectPath) =>
    ipcRenderer.invoke('autocomplete:modelProperties', modelClass, projectPath),

  // Menu Events
  onMenuOpenProject: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:openProject', handler)
    return () => ipcRenderer.removeListener('menu:openProject', handler)
  },
  onMenuCloseTab: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:closeTab', handler)
    return () => ipcRenderer.removeListener('menu:closeTab', handler)
  },
  onMenuNextTab: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:nextTab', handler)
    return () => ipcRenderer.removeListener('menu:nextTab', handler)
  },
  onMenuPrevTab: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:prevTab', handler)
    return () => ipcRenderer.removeListener('menu:prevTab', handler)
  },
  onMenuExecute: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:execute', handler)
    return () => ipcRenderer.removeListener('menu:execute', handler)
  },
  onMenuClearOutput: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:clearOutput', handler)
    return () => ipcRenderer.removeListener('menu:clearOutput', handler)
  },
  onMenuClearAllPanels: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:clearAllPanels', handler)
    return () => ipcRenderer.removeListener('menu:clearAllPanels', handler)
  },
  snippetsList: (scope, projectId) => ipcRenderer.invoke('snippets:list', scope, projectId),
  snippetsRead: (ref) => ipcRenderer.invoke('snippets:read', ref),
  snippetsWrite: (ref, code, create) => ipcRenderer.invoke('snippets:write', ref, code, create),
  snippetsRename: (ref, slug) => ipcRenderer.invoke('snippets:rename', ref, slug),
  snippetsMove: (ref, folder) => ipcRenderer.invoke('snippets:move', ref, folder),
  snippetsCopy: (ref, toScope, projectId, folder) =>
    folder === undefined
      ? ipcRenderer.invoke('snippets:copy', ref, toScope, projectId)
      : ipcRenderer.invoke('snippets:copy', ref, toScope, projectId, folder),
  snippetsCreateFolder: (scope, slug, projectId) =>
    ipcRenderer.invoke('snippets:createFolder', scope, slug, projectId),
  snippetsRenameFolder: (scope, slug, newSlug, projectId) =>
    ipcRenderer.invoke('snippets:renameFolder', scope, slug, newSlug, projectId),
  snippetsTrash: (target) => ipcRenderer.invoke('snippets:trash', target),
  snippetsReveal: (ref) => ipcRenderer.invoke('snippets:reveal', ref),
  onSnippetsConverted: (callback) => {
    const handler = (_e: Electron.IpcRendererEvent, count: number) => callback(count)
    ipcRenderer.on('snippets:converted', handler)
    return () => ipcRenderer.removeListener('snippets:converted', handler)
  },
  onMenuSave: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:save', handler)
    return () => ipcRenderer.removeListener('menu:save', handler)
  },
  onMenuSearchSnippets: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:searchSnippets', handler)
    return () => ipcRenderer.removeListener('menu:searchSnippets', handler)
  },
  onMenuSearchFiles: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:searchFiles', handler)
    return () => ipcRenderer.removeListener('menu:searchFiles', handler)
  },
  onMenuSwitchProject: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:switchProject', handler)
    return () => ipcRenderer.removeListener('menu:switchProject', handler)
  },
  onMenuShowShortcuts: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:showShortcuts', handler)
    return () => ipcRenderer.removeListener('menu:showShortcuts', handler)
  },
  onMenuFocusEditor: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:focusEditor', handler)
    return () => ipcRenderer.removeListener('menu:focusEditor', handler)
  },
  onMenuFocusOutput: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:focusOutput', handler)
    return () => ipcRenderer.removeListener('menu:focusOutput', handler)
  },
  onMenuDatabase: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      action: 'toggle' | 'findTable' | 'newSql'
    ) => callback(action)
    ipcRenderer.on('menu:database', handler)
    return () => ipcRenderer.removeListener('menu:database', handler)
  },
  onMenuAssistant: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, action: 'toggle') => callback(action)
    ipcRenderer.on('menu:assistant', handler)
    return () => ipcRenderer.removeListener('menu:assistant', handler)
  },
  onMenuAutoLayout: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:autoLayout', handler)
    return () => ipcRenderer.removeListener('menu:autoLayout', handler)
  },
  onMenuCommandPalette: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:commandPalette', handler)
    return () => ipcRenderer.removeListener('menu:commandPalette', handler)
  },

  // Debugger Server
  debuggerStart: (port?: number) => ipcRenderer.invoke('ray:start', port),
  debuggerStop: () => ipcRenderer.invoke('ray:stop'),
  debuggerReleaseLock: (name: string, stop: boolean) =>
    ipcRenderer.invoke('ray:releaseLock', name, stop),
  debuggerStatus: () => ipcRenderer.invoke('ray:status'),
  onDebuggerEvent: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, debuggerEvent: DebuggerEvent) => {
      callback(debuggerEvent)
    }
    ipcRenderer.on('ray:event', handler)
    return () => ipcRenderer.removeListener('ray:event', handler)
  },
  onDebuggerPortConflict: (callback: (data: { port: number }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { port: number }) => {
      callback(data)
    }
    ipcRenderer.on('ray:portConflict', handler)
    return () => ipcRenderer.removeListener('ray:portConflict', handler)
  },

  // Pail (Laravel log tailing)
  pailStart: (projectPath: string, sshSettings?: SshSettings) =>
    ipcRenderer.invoke('pail:start', projectPath, sshSettings),
  pailStop: (projectPath: string) => ipcRenderer.invoke('pail:stop', projectPath),
  pailStatus: (projectPath: string) => ipcRenderer.invoke('pail:status', projectPath),
  onPailLog: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      projectPath: string,
      entry: PailLogEntry
    ) => {
      callback(projectPath, entry)
    }
    ipcRenderer.on('pail:log', handler)
    return () => ipcRenderer.removeListener('pail:log', handler)
  },
  onPailStopped: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, projectPath: string) => {
      callback(projectPath)
    }
    ipcRenderer.on('pail:stopped', handler)
    return () => ipcRenderer.removeListener('pail:stopped', handler)
  },
  onPailError: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, projectPath: string, message: string) => {
      callback(projectPath, message)
    }
    ipcRenderer.on('pail:error', handler)
    return () => ipcRenderer.removeListener('pail:error', handler)
  },

  // SSH Tunnel
  sshTunnelOpen: (sshSettings: SshSettings, ports: number[]) =>
    ipcRenderer.invoke('sshTunnel:open', sshSettings, ports),
  sshTunnelClose: (sshSettings: SshSettings) => ipcRenderer.invoke('sshTunnel:close', sshSettings),
  sshTunnelStatus: (sshSettings: SshSettings) =>
    ipcRenderer.invoke('sshTunnel:status', sshSettings),

  // Editor State & History
  getEditorState: (projectId: string) => ipcRenderer.invoke('editor:getState', projectId),
  saveEditorState: (projectId: string, code: string) =>
    ipcRenderer.invoke('editor:saveState', projectId, code),
  getLayout: (projectId: string) => ipcRenderer.invoke('editor:getLayout', projectId),
  saveLayout: (projectId: string, layout: MosaicLayout) =>
    ipcRenderer.invoke('editor:saveLayout', projectId, layout),
  getDatabaseLayout: (projectId: string) =>
    ipcRenderer.invoke('editor:getDatabaseLayout', projectId),
  saveDatabaseLayout: (projectId: string, layout: DatabaseLayout) =>
    ipcRenderer.invoke('editor:saveDatabaseLayout', projectId, layout),
  getRunHistory: (projectId: string) => ipcRenderer.invoke('editor:getHistory', projectId),
  addRunHistory: (projectId: string, entry) =>
    ipcRenderer.invoke('editor:addHistory', projectId, entry),
  clearRunHistory: (projectId: string) => ipcRenderer.invoke('editor:clearHistory', projectId),
  formatPhpCode: (code: string) => ipcRenderer.invoke('editor:formatPhp', code),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:getAll'),
  getSetting: (key) => ipcRenderer.invoke('settings:get', key),
  setSetting: (key, value) => ipcRenderer.invoke('settings:set', key, value),
  updateSettings: (updates) => ipcRenderer.invoke('settings:update', updates),
  resetSettings: () => ipcRenderer.invoke('settings:reset'),

  // Menu Events for Settings
  onMenuShowSettings: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:showSettings', handler)
    return () => ipcRenderer.removeListener('menu:showSettings', handler)
  },
  onMenuShowAbout: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:showAbout', handler)
    return () => ipcRenderer.removeListener('menu:showAbout', handler)
  },

  // File System Operations
  readDirectory: (dirPath) => ipcRenderer.invoke('fs:readDirectory', dirPath),
  readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('fs:writeFile', filePath, content),
  deleteFile: (filePath) => ipcRenderer.invoke('fs:deleteFile', filePath),
  renameFile: (oldPath, newPath) => ipcRenderer.invoke('fs:renameFile', oldPath, newPath),
  createFile: (filePath, content) => ipcRenderer.invoke('fs:createFile', filePath, content || ''),
  createFolder: (folderPath) => ipcRenderer.invoke('fs:createFolder', folderPath),
  showInFinder: (filePath) => ipcRenderer.invoke('fs:showInFinder', filePath),
  openInExternalEditor: (filePath) => ipcRenderer.invoke('fs:openInExternalEditor', filePath),
  searchFiles: (baseDir, query) => ipcRenderer.invoke('fs:searchFiles', baseDir, query),

  // File Watcher
  watcherStart: (projectPath) => ipcRenderer.invoke('watcher:start', projectPath),
  watcherStop: (projectPath) => ipcRenderer.invoke('watcher:stop', projectPath),
  watcherStatus: (projectPath) => ipcRenderer.invoke('watcher:status', projectPath),
  onWatcherFileChange: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      projectPath: string,
      event: FileWatchEvent
    ) => {
      callback(projectPath, event)
    }
    ipcRenderer.on('watcher:fileChange', handler)
    return () => ipcRenderer.removeListener('watcher:fileChange', handler)
  },
  onWatcherError: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, projectPath: string, error: string) => {
      callback(projectPath, error)
    }
    ipcRenderer.on('watcher:error', handler)
    return () => ipcRenderer.removeListener('watcher:error', handler)
  },

  // Git Integration
  gitInitialize: (projectPath) => ipcRenderer.invoke('git:initialize', projectPath),
  gitGetStatus: (projectPath) => ipcRenderer.invoke('git:getStatus', projectPath),
  gitRefreshStatus: (projectPath) => ipcRenderer.invoke('git:refreshStatus', projectPath),
  gitIsIgnored: (projectPath, filePath) =>
    ipcRenderer.invoke('git:isIgnored', projectPath, filePath),
  gitGetFileStatus: (projectPath, filePath) =>
    ipcRenderer.invoke('git:getFileStatus', projectPath, filePath),
  gitGetIgnoredFiles: (projectPath, filePaths) =>
    ipcRenderer.invoke('git:getIgnoredFiles', projectPath, filePaths),
  gitCleanup: (projectPath) => ipcRenderer.invoke('git:cleanup', projectPath),
  onGitStatusChanged: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, projectPath: string, status: GitStatus) => {
      callback(projectPath, status)
    }
    ipcRenderer.on('git:statusChanged', handler)
    return () => ipcRenderer.removeListener('git:statusChanged', handler)
  },

  // Database Viewer
  databaseGetAvailableConnections: (projectPath, sshSettings?) =>
    ipcRenderer.invoke('database:getAvailableConnections', projectPath, sshSettings),
  databaseGetConnectionInfo: (projectPath, sshSettings?, connectionName?, databaseOverride?) =>
    ipcRenderer.invoke(
      'database:getConnectionInfo',
      projectPath,
      sshSettings,
      connectionName,
      databaseOverride
    ),
  databaseGetTables: (projectPath, sshSettings?, connectionName?, databaseOverride?) =>
    ipcRenderer.invoke(
      'database:getTables',
      projectPath,
      sshSettings,
      connectionName,
      databaseOverride
    ),
  databaseGetColumns: (projectPath, table, sshSettings?, connectionName?, databaseOverride?) =>
    ipcRenderer.invoke(
      'database:getColumns',
      projectPath,
      table,
      sshSettings,
      connectionName,
      databaseOverride
    ),
  databaseGetForeignKeys: (projectPath, table, sshSettings?, connectionName?, databaseOverride?) =>
    ipcRenderer.invoke(
      'database:getForeignKeys',
      projectPath,
      table,
      sshSettings,
      connectionName,
      databaseOverride
    ),
  databaseGetFkLabels: (projectPath, requests, sshSettings?, connectionName?, databaseOverride?) =>
    ipcRenderer.invoke(
      'database:getFkLabels',
      projectPath,
      requests,
      sshSettings,
      connectionName,
      databaseOverride
    ),
  databaseExplain: (projectPath, sql, sshSettings?, connectionName?, databaseOverride?) =>
    ipcRenderer.invoke(
      'database:explain',
      projectPath,
      sql,
      sshSettings,
      connectionName,
      databaseOverride
    ),
  databaseGetData: (
    projectPath,
    table,
    options,
    sshSettings?,
    connectionName?,
    databaseOverride?
  ) =>
    ipcRenderer.invoke(
      'database:getData',
      projectPath,
      table,
      options,
      sshSettings,
      connectionName,
      databaseOverride
    ),
  databaseExecuteRaw: (projectPath, sql, sshSettings?, connectionName?, databaseOverride?) =>
    ipcRenderer.invoke(
      'database:executeRaw',
      projectPath,
      sql,
      sshSettings,
      connectionName,
      databaseOverride
    ),
  databaseActivityBatch: (projectPath, request, sshSettings?, connectionName?, databaseOverride?) =>
    ipcRenderer.invoke(
      'database:activityBatch',
      projectPath,
      request,
      sshSettings,
      connectionName,
      databaseOverride
    ),
  databaseCancel: (runId) => ipcRenderer.invoke('database:cancel', runId),
  databaseExportCsv: (projectPath, request, sshSettings?, connectionName?, databaseOverride?) =>
    ipcRenderer.invoke(
      'database:exportCsv',
      projectPath,
      request,
      sshSettings,
      connectionName,
      databaseOverride
    ),
  databaseCommitChanges: (projectPath, payload, sshSettings?, connectionName?, databaseOverride?) =>
    ipcRenderer.invoke(
      'database:commitChanges',
      projectPath,
      payload,
      sshSettings,
      connectionName,
      databaseOverride
    ),

  // Window State
  isFullscreen: () => ipcRenderer.invoke('window:isFullscreen'),
  setUnsavedCount: (count) => ipcRenderer.invoke('window:setUnsavedCount', count),
  onConfirmClose: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, request: CloseConfirmationRequest) => {
      callback(request)
    }
    ipcRenderer.on('window:confirmClose', handler)
    return () => ipcRenderer.removeListener('window:confirmClose', handler)
  },
  answerCloseConfirmation: (discard) => ipcRenderer.invoke('window:confirmCloseResult', discard),
  onFullscreenChange: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, isFullscreen: boolean) => {
      callback(isFullscreen)
    }
    ipcRenderer.on('window:fullscreenChange', handler)
    return () => ipcRenderer.removeListener('window:fullscreenChange', handler)
  },

  // AI Assistant
  aiSendMessage: (conversationId, messages, projectPath, database) =>
    ipcRenderer.invoke('ai:sendMessage', conversationId, messages, projectPath, database),
  aiCancelStream: (conversationId) => ipcRenderer.invoke('ai:cancelStream', conversationId),
  aiClearConversation: (conversationId) =>
    ipcRenderer.invoke('ai:clearConversation', conversationId),
  aiTestConnection: () => ipcRenderer.invoke('ai:testConnection'),
  aiChat: (messages) => ipcRenderer.invoke('ai:chat', messages),
  aiProposeSql: (request) => ipcRenderer.invoke('ai:proposeSql', request),
  aiResolveToolResult: (toolCallId, result) =>
    ipcRenderer.invoke('ai:resolveToolResult', toolCallId, result),
  aiAnswerToolRequest: (id, answer) => ipcRenderer.invoke('ai:answerToolRequest', id, answer),
  aiOpenClaudeLogin: () => ipcRenderer.invoke('ai:openClaudeLogin'),
  aiGetCompletion: (request) => ipcRenderer.invoke('ai:getCompletion', request),
  aiGetModels: (provider, forceRefresh) =>
    ipcRenderer.invoke('ai:getModels', provider, forceRefresh) as Promise<AIModelFetchResult>,
  aiGetOllamaModels: () =>
    ipcRenderer.invoke('ai:getOllamaModels') as Promise<{
      available: boolean
      models: string[]
      error?: string
    }>,
  aiCheckOllamaStatus: () =>
    ipcRenderer.invoke('ai:checkOllamaStatus') as Promise<{ running: boolean }>,
  aiCheckClaudeCodeStatus: () =>
    ipcRenderer.invoke('ai:checkClaudeCodeStatus') as Promise<{
      installed: boolean
      authenticated: boolean
    }>,
  onAIStreamChunk: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, chunk: AIStreamChunk) => {
      callback(chunk)
    }
    ipcRenderer.on('ai:streamChunk', handler)
    return () => ipcRenderer.removeListener('ai:streamChunk', handler)
  },
  onAIStreamError: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, error: AIStreamErrorEvent) => {
      callback(error)
    }
    ipcRenderer.on('ai:streamError', handler)
    return () => ipcRenderer.removeListener('ai:streamError', handler)
  },
  onAIToolRequest: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, request: ToolRequest) => {
      callback(request)
    }
    ipcRenderer.on('ai:toolRequest', handler)
    return () => ipcRenderer.removeListener('ai:toolRequest', handler)
  },
  onAIToolRequestWithdrawn: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, event: ToolRequestWithdrawn) => {
      callback(event)
    }
    ipcRenderer.on('ai:toolRequestWithdrawn', handler)
    return () => ipcRenderer.removeListener('ai:toolRequestWithdrawn', handler)
  },
  onAIToolActivity: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, activity: ToolActivityEvent) => {
      callback(activity)
    }
    ipcRenderer.on('ai:toolActivity', handler)
    return () => ipcRenderer.removeListener('ai:toolActivity', handler)
  },
  onAIModelDeprecated: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      data: { model: string; provider: string }
    ) => {
      callback(data)
    }
    ipcRenderer.on('ai:modelDeprecated', handler)
    return () => ipcRenderer.removeListener('ai:modelDeprecated', handler)
  },

  // Permissions (macOS TCC pre-flight for Claude Code)
  permissionsGetStatus: () =>
    ipcRenderer.invoke('permissions:getStatus') as Promise<PermissionsSnapshot>,
  permissionsRequest: (folder) =>
    ipcRenderer.invoke('permissions:request', folder) as Promise<FolderAccessStatus>,
  permissionsMarkModalShown: () => ipcRenderer.invoke('permissions:markModalShown'),
  permissionsOpenSystemSettings: () => ipcRenderer.invoke('permissions:openSystemSettings'),

  // Updates
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateDownload: () => ipcRenderer.invoke('update:download'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  updateGetStatus: () => ipcRenderer.invoke('update:getStatus'),
  onUpdateStatus: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => {
      callback(status)
    }
    ipcRenderer.on('update:status', handler)
    return () => ipcRenderer.removeListener('update:status', handler)
  },
  breakGlassStart: (projectPath, minutes, typedName) =>
    ipcRenderer.invoke('breakGlass:start', projectPath, minutes, typedName),
  breakGlassExtend: (projectPath) => ipcRenderer.invoke('breakGlass:extend', projectPath),
  breakGlassEnd: (projectPath) => ipcRenderer.invoke('breakGlass:end', projectPath),
  breakGlassStatus: () => ipcRenderer.invoke('breakGlass:status'),
  breakGlassLog: (projectPath) => ipcRenderer.invoke('breakGlass:log', projectPath),
  onBreakGlassChanged: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      change: { projectPath: string; until: number | null }
    ) => callback(change)
    ipcRenderer.on('breakGlass:changed', handler)
    return () => ipcRenderer.removeListener('breakGlass:changed', handler)
  },
  onBreakGlassLogFailed: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, message: string) => callback(message)
    ipcRenderer.on('breakGlass:logFailed', handler)
    return () => ipcRenderer.removeListener('breakGlass:logFailed', handler)
  },
  conversationsList: (projectId) => ipcRenderer.invoke('conversations:list', projectId),
  conversationsLoad: (projectId, id) => ipcRenderer.invoke('conversations:load', projectId, id),
  conversationsSave: (conversation) => ipcRenderer.invoke('conversations:save', conversation),
  conversationsRemove: (projectId, id) => ipcRenderer.invoke('conversations:remove', projectId, id),
  conversationsRemoveAll: (projectId) => ipcRenderer.invoke('conversations:removeAll', projectId)
}

contextBridge.exposeInMainWorld('electronAPI', electronAPI)

// Type augmentation for the window object
declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
