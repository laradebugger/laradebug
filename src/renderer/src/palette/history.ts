import { Clock, Trash2 } from 'lucide-vue-next'
import type { PaletteProvider, PaletteItem } from '../composables/usePalette'
import { useHistoryStore } from '../stores/historyStore'

function firstLine(code: string): string {
  return (
    code
      .split('\n')
      .find((l) => l.trim() !== '')
      ?.trim() ?? '(empty)'
  )
}

function relative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.round(diff / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return new Date(iso).toLocaleDateString()
}

const CLEAR = '__clear__'

export function historyProvider(
  load: (code: string) => void,
  clear: () => void | Promise<void>
): PaletteProvider {
  return {
    id: 'history',
    label: 'History',
    placeholder: 'Search past runs…',
    emptyText: 'No run matches',
    search(query) {
      const q = query.trim().toLowerCase()
      const entries = useHistoryStore().entries
      const rows: PaletteItem[] = entries
        .filter((e) => !q || e.code.toLowerCase().includes(q))
        .map((e) => ({
          id: e.id,
          title: firstLine(e.code),
          subtitle: relative(e.timestamp),
          hint: e.executionTime !== undefined ? `${Math.round(e.executionTime)} ms` : undefined,
          icon: Clock
        }))
      // Deleting run history (which can hold pasted secrets) comes first, so the row limit never hides it
      if (!q && entries.length > 0)
        rows.unshift({ id: CLEAR, title: 'Clear history…', icon: Trash2 })
      return rows
    },
    select(item) {
      if (item.id === CLEAR) {
        void clear()
        return
      }
      const entry = useHistoryStore().entries.find((e) => e.id === item.id)
      if (entry) load(entry.code)
    }
  }
}
