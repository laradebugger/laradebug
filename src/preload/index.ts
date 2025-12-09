import { contextBridge, ipcRenderer } from 'electron'

// Types for the API
export interface ElectronAPI {
  // Dialog
  selectDirectory: () => Promise<string | null>

  // Project Management
  validateProject: (path: string) => Promise<ValidationResult>
  getRecentProjects: () => Promise<Project[]>
  addProject: (project: Project) => Promise<void>
  removeProject: (id: string) => Promise<void>

  // Tinker Execution
  startSession: (projectPath: string) => Promise<string>
  executeCode: (sessionId: string, code: string) => Promise<ExecutionResult>
  stopSession: (sessionId: string) => Promise<void>

  // Autocomplete
  getProjectClasses: (projectPath: string) => Promise<ClassInfo[]>
  getClassMethods: (className: string, projectPath: string) => Promise<MethodInfo[]>
  getProjectFunctions: (projectPath: string) => Promise<FunctionInfo[]>
  getProjectFacades: (projectPath: string) => Promise<FacadeInfo[]>

  // Snippets
  getSnippets: () => Promise<Snippet[]>
  saveSnippet: (snippet: Omit<Snippet, 'id' | 'createdAt'>) => Promise<Snippet>
  deleteSnippet: (id: number) => Promise<void>

  // Events
  onTinkerOutput: (callback: (sessionId: string, output: string) => void) => () => void
  onTinkerError: (callback: (sessionId: string, error: string) => void) => () => void
}

export interface ValidationResult {
  valid: boolean
  errors: string[]
  projectInfo?: {
    name: string
    laravelVersion: string
    phpVersion: string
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

export interface ExecutionResult {
  success: boolean
  output: string
  error?: string
  executionTime: number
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

// Expose the API to the renderer process
const electronAPI: ElectronAPI = {
  // Dialog
  selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),

  // Project Management
  validateProject: (path) => ipcRenderer.invoke('project:validate', path),
  getRecentProjects: () => ipcRenderer.invoke('project:getRecent'),
  addProject: (project) => ipcRenderer.invoke('project:add', project),
  removeProject: (id) => ipcRenderer.invoke('project:remove', id),

  // Tinker Execution
  startSession: (projectPath) => ipcRenderer.invoke('tinker:start', projectPath),
  executeCode: (sessionId, code) => ipcRenderer.invoke('tinker:execute', sessionId, code),
  stopSession: (sessionId) => ipcRenderer.invoke('tinker:stop', sessionId),

  // Autocomplete
  getProjectClasses: (projectPath) => ipcRenderer.invoke('autocomplete:classes', projectPath),
  getClassMethods: (className, projectPath) => ipcRenderer.invoke('autocomplete:methods', className, projectPath),
  getProjectFunctions: (projectPath) => ipcRenderer.invoke('autocomplete:functions', projectPath),
  getProjectFacades: (projectPath) => ipcRenderer.invoke('autocomplete:facades', projectPath),

  // Snippets
  getSnippets: () => ipcRenderer.invoke('snippets:getAll'),
  saveSnippet: (snippet) => ipcRenderer.invoke('snippets:save', snippet),
  deleteSnippet: (id) => ipcRenderer.invoke('snippets:delete', id),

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
  }
}

contextBridge.exposeInMainWorld('electronAPI', electronAPI)

// Type augmentation for the window object
declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
