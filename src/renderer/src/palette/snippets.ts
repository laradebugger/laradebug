import { Code } from 'lucide-vue-next'
import type { PaletteItem, PaletteProvider } from '../composables/usePalette'
import { useSnippetsStore } from '../stores/snippetsStore'
import { nameFromSlug, stripOpenTag } from '@shared/snippets'
import type { SnippetEntry, SnippetRef } from '../types'

const keyOf = (e: SnippetEntry) => `${e.scope}:${e.folder ?? ''}/${e.slug}`
const refOf = (e: SnippetEntry): SnippetRef => ({
  scope: e.scope,
  ...(e.scope === 'project' ? { projectId: e.projectId } : {}),
  folder: e.folder,
  slug: e.slug
})

/**
 * Snippets in the palette (⌘⇧S): grouped This project · <Folder> before Everywhere, matched on
 * name, folder and code, with a 3-line preview. ↵ inserts with its fields to Tab through,
 * ⌘↵ inserts with the defaults and runs, ⌥↵ opens it as a tab.
 */
export function snippetsProvider(deps: {
  insertSnippet: (code: string) => void
  runSnippetCode: (code: string, name: string) => void
  openSnippet: (ref: SnippetRef) => void
}): PaletteProvider {
  // Code read once per palette opening (an empty query), files are small and local
  const codes = new Map<string, string>()
  let entries: SnippetEntry[] = []

  async function codeOf(e: SnippetEntry): Promise<string> {
    const key = keyOf(e)
    if (!codes.has(key)) {
      try {
        codes.set(key, stripOpenTag(await window.electronAPI.snippetsRead(refOf(e))))
      } catch {
        codes.set(key, '')
      }
    }
    return codes.get(key)!
  }

  return {
    id: 'snippets',
    label: 'Snippets',
    placeholder: 'Search snippets…',
    emptyText: 'No snippet matches',
    async search(query) {
      const store = useSnippetsStore()
      if (!query.trim() || entries.length === 0) {
        codes.clear()
        await store.refresh()
        // Folders first, each folder together (one heading), then loose snippets; by name inside
        const byFolder = (a: SnippetEntry, b: SnippetEntry) =>
          (a.folder === null ? 1 : 0) - (b.folder === null ? 1 : 0) ||
          (a.folder ?? '').localeCompare(b.folder ?? '') ||
          a.name.localeCompare(b.name)
        entries = [
          ...[...store.project.snippets].sort(byFolder),
          ...[...store.global.snippets].sort(byFolder)
        ]
      }
      const words = query.toLowerCase().split(/\s+/).filter(Boolean)
      const items: PaletteItem[] = []
      for (const e of entries) {
        const folder = e.folder ? nameFromSlug(e.folder) : ''
        const code = await codeOf(e)
        const label = `${e.name} ${folder}`.toLowerCase()
        const byName = words.every((w) => label.includes(w))
        const byCode =
          !byName && words.length > 0 && words.every((w) => code.toLowerCase().includes(w))
        if (!byName && !byCode) continue
        const lines = code.split('\n')
        const scope = e.scope === 'project' ? 'This project' : 'Everywhere'
        items.push({
          id: keyOf(e),
          title: e.name,
          subtitle: byCode ? 'matches the code' : undefined,
          section: folder ? `${scope} · ${folder}` : scope,
          preview: lines.slice(0, 3).join('\n'),
          hint: `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`,
          icon: Code
        })
      }
      return items
    },
    async select(item, mods) {
      const entry = entries.find((e) => keyOf(e) === item.id)
      if (!entry) return
      if (mods.alt) return deps.openSnippet(refOf(entry))
      const code = await codeOf(entry)
      if (mods.meta) deps.runSnippetCode(code, entry.name)
      else deps.insertSnippet(code)
    }
  }
}
