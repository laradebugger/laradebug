import Store from 'electron-store'

export interface RunHistoryEntry {
  id: string
  code: string
  output: string
  outputFormat: string
  timestamp: string
  executionTime?: number
}

export interface EditorState {
  code: string
  projectId: string
}

interface StoreSchema {
  editorState: Record<string, EditorState> // keyed by projectId
  runHistory: Record<string, RunHistoryEntry[]> // keyed by projectId
}

export class EditorStateService {
  private store: Store<StoreSchema>
  private maxHistoryEntries = 5

  constructor() {
    this.store = new Store<StoreSchema>({
      name: 'editor-state',
      defaults: {
        editorState: {},
        runHistory: {}
      }
    })
  }

  // Editor State (code persistence)
  getEditorState(projectId: string): EditorState | null {
    const states = this.store.get('editorState', {})
    return states[projectId] || null
  }

  saveEditorState(projectId: string, code: string): void {
    const states = this.store.get('editorState', {})
    states[projectId] = { code, projectId }
    this.store.set('editorState', states)
  }

  // Run History
  getRunHistory(projectId: string): RunHistoryEntry[] {
    const history = this.store.get('runHistory', {})
    return history[projectId] || []
  }

  addRunHistoryEntry(
    projectId: string,
    entry: Omit<RunHistoryEntry, 'id' | 'timestamp'>
  ): RunHistoryEntry {
    const history = this.store.get('runHistory', {})
    const projectHistory = history[projectId] || []

    const newEntry: RunHistoryEntry = {
      ...entry,
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString()
    }

    // Add to beginning, keep only last N entries
    projectHistory.unshift(newEntry)
    history[projectId] = projectHistory.slice(0, this.maxHistoryEntries)
    this.store.set('runHistory', history)

    return newEntry
  }

  clearRunHistory(projectId: string): void {
    const history = this.store.get('runHistory', {})
    history[projectId] = []
    this.store.set('runHistory', history)
  }
}
