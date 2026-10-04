import { Clock } from 'lucide-vue-next'
import type { PaletteProvider } from '../composables/usePalette'
import { useHistoryStore } from '../stores/historyStore'

function firstLine(code: string): string {
  return code.split('\n').find((l) => l.trim() !== '')?.trim() ?? '(empty)'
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

export function historyProvider(load: (code: string) => void): PaletteProvider {
  return {
    id: 'history',
    label: 'History',
    placeholder: 'Search past runs…',
    emptyText: 'No run matches',
    search(query) {
      const q = query.trim().toLowerCase()
      return useHistoryStore()
        .entries.filter((e) => !q || e.code.toLowerCase().includes(q))
        .map((e) => ({
          id: e.id,
          title: firstLine(e.code),
          subtitle: relative(e.timestamp),
          hint: e.executionTime !== undefined ? `${Math.round(e.executionTime)} ms` : undefined,
          icon: Clock
        }))
    },
    select(item) {
      const entry = useHistoryStore().entries.find((e) => e.id === item.id)
      if (entry) load(entry.code)
    }
  }
}
