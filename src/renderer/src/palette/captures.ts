import { Database, Globe, Bug, ScrollText } from 'lucide-vue-next'
import type { PaletteProvider, PaletteItem } from '../composables/usePalette'
import type {
  PanelType,
  SQLQuery,
  HttpRequest,
  DebuggerEvent,
  PailLogEntry
} from '../../../shared/types'
import { useSessionStore } from '../stores/sessionStore'
import { useProjectStore } from '../stores/projectStore'
import { useHttpStore } from '../stores/httpStore'
import { useDebuggerStore } from '../stores/debuggerStore'
import { usePailStore } from '../stores/pailStore'
import { useModalStack } from '../composables/useModalStack'

// Queries, requests, dumps and logs of the current run; `filter` limits to one panel
type Item = SQLQuery | HttpRequest | DebuggerEvent | PailLogEntry
const registry = new Map<string, { panel: PanelType; item: Item; index: number }>()

function pathOf(url: string): string {
  try {
    return new URL(url).pathname
  } catch {
    return url
  }
}

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour12: false })
}

function put(
  panel: PanelType,
  item: Item,
  index: number,
  fields: Omit<PaletteItem, 'id'>
): PaletteItem {
  const id = `${panel}:${index}`
  registry.set(id, { panel, item, index })
  return { id, ...fields }
}

function queries(): PaletteItem[] {
  const projects = useProjectStore()
  const session = projects.activeProject
    ? useSessionStore().getSession(projects.activeProject.id)
    : undefined
  return (session?.sqlQueries ?? []).map((q, i) =>
    put('sql', q, i, {
      title: q.query.length > 100 ? q.query.slice(0, 100) + '…' : q.query,
      hint: `${q.time.toFixed(2)} ms`,
      icon: Database
    })
  )
}

function requests(): PaletteItem[] {
  return useHttpStore().requests.map((r, i) =>
    put('http', r, i, {
      title: `${r.method} ${pathOf(r.url)}`,
      subtitle: clock(r.timestamp),
      hint: r.statusCode ? String(r.statusCode) : 'pending',
      icon: Globe
    })
  )
}

function dumps(): PaletteItem[] {
  return useDebuggerStore().filteredEvents.map((e, i) =>
    put('debugger', e, i, {
      title: e.label
        ? `[${e.type}] ${e.label}`
        : typeof e.content === 'string'
          ? e.content.slice(0, 80)
          : `[${e.type}]`,
      subtitle: clock(e.timestamp),
      icon: Bug
    })
  )
}

function logs(): PaletteItem[] {
  return usePailStore().logs.map((l, i) =>
    put('pail', l, i, {
      title: l.message.length > 100 ? l.message.slice(0, 100) + '…' : l.message,
      subtitle: clock(l.timestamp),
      hint: l.level,
      icon: ScrollText
    })
  )
}

const titles: Record<PanelType, (index: number) => string> = {
  sql: (i) => `SQL Query #${i + 1}`,
  http: (i) => `HTTP Request #${i + 1}`,
  debugger: (i) => `Debugger Event #${i + 1}`,
  pail: (i) => `Log Entry #${i + 1}`,
  output: (i) => `Output #${i + 1}`
}

export const capturesProvider: PaletteProvider = {
  id: 'captures',
  label: 'Captures',
  placeholder: 'Search queries, requests, dumps and logs…',
  emptyText: 'Nothing captured matches',
  search(query, _signal, filter) {
    registry.clear()
    const all: PaletteItem[] = [
      ...(!filter || filter === 'sql' ? queries() : []),
      ...(!filter || filter === 'http' ? requests() : []),
      ...(!filter || filter === 'debugger' ? dumps() : []),
      ...(!filter || filter === 'pail' ? logs() : [])
    ]
    const q = query.trim().toLowerCase()
    return q
      ? all.filter((i) =>
          `${i.title} ${i.subtitle ?? ''} ${i.hint ?? ''}`.toLowerCase().includes(q)
        )
      : all
  },
  select(item) {
    const hit = registry.get(item.id)
    if (!hit) return
    useModalStack().pushDetailModal(hit.panel, hit.item, titles[hit.panel](hit.index), hit.index)
  }
}
