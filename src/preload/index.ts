import { contextBridge, ipcRenderer } from 'electron'

// Types for the API
export interface ModelPropertyInfo {
  name: string
  type: 'attribute' | 'relationship' | 'accessor'
  dataType?: string
  relationshipType?: string
  relatedModel?: string
}

export interface SaveFileOptions {
  title: string
  defaultPath: string
  filters: { name: string; extensions: string[] }[]
  content: string
}

export interface ElectronAPI {
  // Dialog
  selectDirectory: () => Promise<string | null>
  saveFile: (options: SaveFileOptions) => Promise<{ success: boolean; filePath?: string; error?: string }>

  // Project Management
  validateProject: (path: string) => Promise<ValidationResult>
  getRecentProjects: () => Promise<Project[]>
  addProject: (project: Project) => Promise<void>
  removeProject: (id: string) => Promise<void>
  getProjectEnv: (projectPath: string) => Promise<{ env: string }>
  checkRayInstalled: (projectPath: string) => Promise<boolean>

  // Tinker Execution
  startSession: (projectPath: string) => Promise<string>
  executeCode: (sessionId: string, code: string, options?: { interceptHttp?: boolean }) => Promise<ExecutionResult>
  stopSession: (sessionId: string) => Promise<void>

  // Autocomplete
  getProjectClasses: (projectPath: string) => Promise<ClassInfo[]>
  getClassMethods: (className: string, projectPath: string) => Promise<MethodInfo[]>
  getProjectFunctions: (projectPath: string) => Promise<FunctionInfo[]>
  getProjectFacades: (projectPath: string) => Promise<FacadeInfo[]>
  getEloquentMethods: (projectPath: string) => Promise<MethodInfo[]>
  getModelProperties: (modelClass: string, projectPath: string) => Promise<ModelPropertyInfo[]>

  // Snippets
  getSnippets: () => Promise<Snippet[]>
  saveSnippet: (snippet: Omit<Snippet, 'id' | 'createdAt'>) => Promise<Snippet>
  updateSnippet: (id: number, snippet: Partial<Omit<Snippet, 'id' | 'createdAt'>>) => Promise<Snippet | null>
  deleteSnippet: (id: number) => Promise<void>
  searchSnippets: (query: string) => Promise<Snippet[]>
  getSnippetTags: () => Promise<string[]>

  // Events
  onTinkerOutput: (callback: (sessionId: string, output: string) => void) => () => void
  onTinkerError: (callback: (sessionId: string, error: string) => void) => () => void

  // Menu Events
  onMenuNewTab: (callback: () => void) => () => void
  onMenuCloseTab: (callback: () => void) => () => void
  onMenuOpenProject: (callback: () => void) => () => void
  onMenuExecute: (callback: () => void) => () => void
  onMenuClearOutput: (callback: () => void) => () => void
  onMenuSaveSnippet: (callback: () => void) => () => void
  onMenuShowShortcuts: (callback: () => void) => () => void

  // Ray Server
  rayStart: (port?: number) => Promise<{ success: boolean; error?: string }>
  rayStop: () => Promise<{ success: boolean; error?: string }>
  rayStatus: () => Promise<{ isRunning: boolean }>
  onRayEvent: (callback: (event: RayEvent) => void) => () => void

  // Pail (Laravel log tailing)
  pailStart: (projectPath: string) => Promise<{ success: boolean; error?: string }>
  pailStop: (projectPath: string) => Promise<{ success: boolean }>
  pailStatus: (projectPath: string) => Promise<{ isRunning: boolean }>
  onPailLog: (callback: (projectPath: string, entry: PailLogEntry) => void) => () => void
  onPailStopped: (callback: (projectPath: string) => void) => () => void

  // Editor State & History
  getEditorState: (projectId: string) => Promise<EditorState | null>
  saveEditorState: (projectId: string, code: string) => Promise<void>
  getRunHistory: (projectId: string) => Promise<RunHistoryEntry[]>
  addRunHistory: (projectId: string, entry: { code: string; output: string; outputFormat: string; executionTime?: number }) => Promise<RunHistoryEntry>
  clearRunHistory: (projectId: string) => Promise<void>
}

export interface ValidationResult {
  valid: boolean
  errors: string[]
  projectInfo?: {
    name: string
    laravelVersion: string
    phpVersion: string
    hasRay: boolean
  }
}

export interface Project {
  id: string
  name: string
  path: string
  laravelVersion?: string
  phpVersion?: string
  lastOpened: string
}

export type OutputFormat = 'plain' | 'json' | 'xml' | 'html' | 'php-dump' | 'csv' | 'sql'

export interface ExecutionResult {
  success: boolean
  output: string
  error?: string
  executionTime: number
  outputFormat: OutputFormat
  sqlQueries?: Array<{ query: string; bindings: unknown[]; time: number }>
  httpRequests?: HttpRequest[]
}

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

export interface Snippet {
  id: number
  title: string
  code: string
  tags: string[]
  createdAt: string
}

export interface RayEvent {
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

export interface PailLogEntry {
  id: string
  timestamp: string
  level: 'debug' | 'info' | 'notice' | 'warning' | 'error' | 'critical' | 'alert' | 'emergency'
  message: string
  context?: Record<string, unknown>
  raw: string
}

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

// Expose the API to the renderer process
const electronAPI: ElectronAPI = {
  // Dialog
  selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),
  saveFile: (options) => ipcRenderer.invoke('dialog:saveFile', options),

  // Project Management
  validateProject: (path) => ipcRenderer.invoke('project:validate', path),
  getRecentProjects: () => ipcRenderer.invoke('project:getRecent'),
  addProject: (project) => ipcRenderer.invoke('project:add', project),
  removeProject: (id) => ipcRenderer.invoke('project:remove', id),
  getProjectEnv: (projectPath) => ipcRenderer.invoke('project:getEnv', projectPath),
  checkRayInstalled: (projectPath) => ipcRenderer.invoke('project:checkRay', projectPath),

  // Tinker Execution
  startSession: (projectPath) => ipcRenderer.invoke('tinker:start', projectPath),
  executeCode: (sessionId, code, options) => ipcRenderer.invoke('tinker:execute', sessionId, code, options),
  stopSession: (sessionId) => ipcRenderer.invoke('tinker:stop', sessionId),

  // Autocomplete
  getProjectClasses: (projectPath) => ipcRenderer.invoke('autocomplete:classes', projectPath),
  getClassMethods: (className, projectPath) => ipcRenderer.invoke('autocomplete:methods', className, projectPath),
  getProjectFunctions: (projectPath) => ipcRenderer.invoke('autocomplete:functions', projectPath),
  getProjectFacades: (projectPath) => ipcRenderer.invoke('autocomplete:facades', projectPath),
  getEloquentMethods: (projectPath) => ipcRenderer.invoke('autocomplete:eloquent', projectPath),
  getModelProperties: (modelClass, projectPath) => ipcRenderer.invoke('autocomplete:modelProperties', modelClass, projectPath),

  // Snippets
  getSnippets: () => ipcRenderer.invoke('snippets:getAll'),
  saveSnippet: (snippet) => ipcRenderer.invoke('snippets:save', snippet),
  updateSnippet: (id, snippet) => ipcRenderer.invoke('snippets:update', id, snippet),
  deleteSnippet: (id) => ipcRenderer.invoke('snippets:delete', id),
  searchSnippets: (query) => ipcRenderer.invoke('snippets:search', query),
  getSnippetTags: () => ipcRenderer.invoke('snippets:getTags'),

  // Events
  onTinkerOutput: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, sessionId: string, output: string) => {
      callback(sessionId, output)
    }
    ipcRenderer.on('tinker:output', handler)
    return () => ipcRenderer.removeListener('tinker:output', handler)
  },
  onTinkerError: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, sessionId: string, error: string) => {
      callback(sessionId, error)
    }
    ipcRenderer.on('tinker:error', handler)
    return () => ipcRenderer.removeListener('tinker:error', handler)
  },

  // Menu Events
  onMenuNewTab: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:newTab', handler)
    return () => ipcRenderer.removeListener('menu:newTab', handler)
  },
  onMenuCloseTab: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:closeTab', handler)
    return () => ipcRenderer.removeListener('menu:closeTab', handler)
  },
  onMenuOpenProject: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:openProject', handler)
    return () => ipcRenderer.removeListener('menu:openProject', handler)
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
  onMenuSaveSnippet: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:saveSnippet', handler)
    return () => ipcRenderer.removeListener('menu:saveSnippet', handler)
  },
  onMenuShowShortcuts: (callback) => {
    const handler = () => callback()
    ipcRenderer.on('menu:showShortcuts', handler)
    return () => ipcRenderer.removeListener('menu:showShortcuts', handler)
  },

  // Ray Server
  rayStart: (port?: number) => ipcRenderer.invoke('ray:start', port),
  rayStop: () => ipcRenderer.invoke('ray:stop'),
  rayStatus: () => ipcRenderer.invoke('ray:status'),
  onRayEvent: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, rayEvent: RayEvent) => {
      callback(rayEvent)
    }
    ipcRenderer.on('ray:event', handler)
    return () => ipcRenderer.removeListener('ray:event', handler)
  },

  // Pail (Laravel log tailing)
  pailStart: (projectPath: string) => ipcRenderer.invoke('pail:start', projectPath),
  pailStop: (projectPath: string) => ipcRenderer.invoke('pail:stop', projectPath),
  pailStatus: (projectPath: string) => ipcRenderer.invoke('pail:status', projectPath),
  onPailLog: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, projectPath: string, entry: PailLogEntry) => {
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

  // Editor State & History
  getEditorState: (projectId: string) => ipcRenderer.invoke('editor:getState', projectId),
  saveEditorState: (projectId: string, code: string) => ipcRenderer.invoke('editor:saveState', projectId, code),
  getRunHistory: (projectId: string) => ipcRenderer.invoke('editor:getHistory', projectId),
  addRunHistory: (projectId: string, entry) => ipcRenderer.invoke('editor:addHistory', projectId, entry),
  clearRunHistory: (projectId: string) => ipcRenderer.invoke('editor:clearHistory', projectId)
}

contextBridge.exposeInMainWorld('electronAPI', electronAPI)

// Type augmentation for the window object
declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
