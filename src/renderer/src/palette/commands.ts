import { Eraser, PanelsLeftBottom, Keyboard, Settings } from 'lucide-vue-next'
import type { PaletteProvider, PaletteItem } from '../composables/usePalette'

export interface CommandDeps {
  clearOutput: () => void
  clearAllPanels: () => void
  autoLayout: () => void
  showShortcuts: () => void
  openPreferences: () => void
}

/** The few app commands that have no row of their own: what the menu has, reachable from ⌘K. */
export function commandsProvider(deps: CommandDeps): PaletteProvider {
  const all: (PaletteItem & { run: () => void })[] = [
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
      return all
        .filter((c) => !q || c.title.toLowerCase().includes(q))
        .map(({ run: _run, ...item }) => item)
    },
    select(item) {
      all.find((c) => c.id === item.id)?.run()
    }
  }
}
