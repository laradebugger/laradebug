import Store from 'electron-store'
import type { MosaicLayout, DatabaseLayout, RunHistoryEntry } from '../../shared/types'
export type { RunHistoryEntry } from '../../shared/types'
import {
  DEFAULT_MOSAIC_LAYOUT,
  isMosaicLayout,
  DEFAULT_DATABASE_LAYOUT,
  isDatabaseLayout
} from '../../shared/types'

export interface EditorState {
  code: string
  projectId: string
}

interface StoreSchema {
  editorState: Record<string, EditorState> // keyed by projectId
  runHistory: Record<string, RunHistoryEntry[]> // keyed by projectId
  layouts: Record<string, MosaicLayout> // keyed by projectId
  databaseLayouts: Record<string, DatabaseLayout> // keyed by projectId
}

export class EditorStateService {
  private store: Store<StoreSchema>
  private maxHistoryEntries = 100 // the History tab lists them; the palette showed 5
  private maxHistoryOutput = 2000 // characters of output kept per entry
  private maxHistoryCode = 20000 // characters of code kept per entry; the store is one JSON file written on every run

  constructor() {
    this.store = new Store<StoreSchema>({
      name: 'editor-state',
      defaults: {
        editorState: {},
        runHistory: {},
        layouts: {},
        databaseLayouts: {}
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

  // Mosaic layout (which panels are collapsed, their weights, the column split)
  getLayout(projectId: string): MosaicLayout | null {
    const layouts = this.store.get('layouts', {})
    const stored = layouts[projectId]
    if (stored === undefined) return null
    // A layout from another version is replaced by the defaults rather than trusted
    return isMosaicLayout(stored) ? stored : { ...DEFAULT_MOSAIC_LAYOUT }
  }

  saveLayout(projectId: string, layout: MosaicLayout): void {
    const layouts = this.store.get('layouts', {})
    layouts[projectId] = layout
    this.store.set('layouts', layouts)
  }

  getDatabaseLayout(projectId: string): DatabaseLayout | null {
    const layouts = this.store.get('databaseLayouts', {})
    const stored = layouts[projectId]
    if (stored === undefined) return null
    return isDatabaseLayout(stored) ? stored : { ...DEFAULT_DATABASE_LAYOUT }
  }

  saveDatabaseLayout(projectId: string, layout: DatabaseLayout): void {
    const layouts = this.store.get('databaseLayouts', {})
    layouts[projectId] = layout
    this.store.set('databaseLayouts', layouts)
  }

  // Run History
  getRunHistory(projectId: string): RunHistoryEntry[] {
    const history = this.store.get('runHistory', {})
    // Entries saved before runs had an identity read as the user's runs
    return (history[projectId] || []).map((e) => ({
      ...e,
      runId: e.runId ?? `run_${crypto.randomUUID()}`,
      source: e.source ?? { kind: 'user' }
    }))
  }

  addRunHistoryEntry(
    projectId: string,
    entry: Omit<RunHistoryEntry, 'id' | 'timestamp'>
  ): RunHistoryEntry {
    const history = this.store.get('runHistory', {})
    const projectHistory = history[projectId] || []

    const newEntry: RunHistoryEntry = {
      ...entry,
      output: entry.output.slice(0, this.maxHistoryOutput),
      code: entry.code.slice(0, this.maxHistoryCode),
      ...(entry.code.length > this.maxHistoryCode ? { codeCut: true as const } : {}),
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
