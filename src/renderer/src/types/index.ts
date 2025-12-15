// Types for the API - matching preload definitions

import {
  ClassInfo,
  FacadeInfo,
  FunctionInfo,
  MethodInfo,
  ModelPropertyInfo,
  Snippet
} from '../../../shared/types'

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
  getEloquentMethods: (projectPath: string) => Promise<MethodInfo[]>
  getModelProperties: (modelClass: string, projectPath: string) => Promise<ModelPropertyInfo[]>

  // Snippets
  getSnippets: () => Promise<Snippet[]>
  saveSnippet: (snippet: Omit<Snippet, 'id' | 'createdAt'>) => Promise<Snippet>
  updateSnippet: (
    id: number,
    snippet: Partial<Omit<Snippet, 'id' | 'createdAt'>>
  ) => Promise<Snippet | null>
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
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
