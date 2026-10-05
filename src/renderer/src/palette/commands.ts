import {
  Eraser,
  PanelsLeftBottom,
  Keyboard,
  Settings,
  Table2,
  Code2,
  Database,
  Sparkles,
  MessageSquare
} from 'lucide-vue-next'
import type { PaletteProvider, PaletteItem } from '../composables/usePalette'

export interface CommandDeps {
  clearOutput: () => void
  clearAllPanels: () => void
  autoLayout: () => void
  showShortcuts: () => void
  openPreferences: () => void
  /** The database drawer: its tables (read when the palette opens), a table, a SQL tab, the toggle */
  database?: {
    tables: () => string[]
    openTable: (name: string) => void
    newSqlTab: () => void
    toggle: () => void
  }
  /** The assistant column: toggle it, or open it with the composer focused */
  assistant?: {
    toggle: () => void
    ask: () => void
  }
}

type Command = PaletteItem & { run: () => void }

/** The drawer's commands, built on each search so the table list is the current one */
function databaseCommands(db: CommandDeps['database']): Command[] {
  if (!db) return []
  return [
    ...db.tables().map((name) => ({
      id: `open-table-${name}`,
      title: `Open table ${name}`,
      icon: Table2,
      run: () => db.openTable(name)
    })),
    { id: 'new-sql-tab', title: 'New SQL tab', hint: '⌘⇧T', icon: Code2, run: db.newSqlTab },
    {
      id: 'toggle-database',
      title: 'Toggle database drawer',
      hint: '⌘⇧D',
      icon: Database,
      run: db.toggle
    }
  ]
}

function assistantCommands(assistant: CommandDeps['assistant']): Command[] {
  if (!assistant) return []
  return [
    {
      id: 'toggle-assistant',
      title: 'Toggle assistant',
      hint: '⌘J',
      icon: Sparkles,
      run: assistant.toggle
    },
    { id: 'ask-assistant', title: 'Ask the assistant…', icon: MessageSquare, run: assistant.ask }
  ]
}

/** The few app commands that have no row of their own: what the menu has, reachable from ⌘K. */
export function commandsProvider(deps: CommandDeps): PaletteProvider {
  const fixed: Command[] = [
    { id: 'clear-output', title: 'Clear output', hint: '⌃L', icon: Eraser, run: deps.clearOutput },
    {
      id: 'clear-all',
      title: 'Clear all panels',
      hint: '⌃⇧L',
      icon: Eraser,
      run: deps.clearAllPanels
    },
    {
      id: 'auto-layout',
      title: 'Auto Layout',
      hint: '⌘⇧A',
      icon: PanelsLeftBottom,
      run: deps.autoLayout
    },
    {
      id: 'shortcuts',
      title: 'Keyboard shortcuts',
      hint: '⌘I',
      icon: Keyboard,
      run: deps.showShortcuts
    },
    {
      id: 'preferences',
      title: 'Preferences',
      hint: '⌘,',
      icon: Settings,
      run: deps.openPreferences
    }
  ]
  return {
    id: 'commands',
    label: 'Commands',
    placeholder: 'Run a command…',
    emptyText: 'No command matches',
    search(query) {
      const q = query.trim().toLowerCase()
      return [...fixed, ...assistantCommands(deps.assistant), ...databaseCommands(deps.database)]
        .filter((c) => !q || c.title.toLowerCase().includes(q))
        .map(({ run: _run, ...item }) => item)
    },
    select(item) {
      ;[...fixed, ...assistantCommands(deps.assistant), ...databaseCommands(deps.database)]
        .find((c) => c.id === item.id)
        ?.run()
    }
  }
}
