import { Code } from 'lucide-vue-next'
import type { PaletteProvider } from '../composables/usePalette'
import { useSnippetsStore } from '../stores/snippetsStore'
import type { SnippetEntry, SnippetRef } from '../types'

// Snippets in the palette (⌘⇧S); the grouped version with previews comes with the palette task
export function snippetsProvider(deps: {
  insertSnippet: (code: string) => void
  runSnippetCode: (code: string, name: string) => void
  openSnippet: (ref: SnippetRef) => void
}): PaletteProvider {
  const all = (): SnippetEntry[] => {
    const s = useSnippetsStore()
    return [...s.project.snippets, ...s.global.snippets]
  }
  const refOf = (e: SnippetEntry): SnippetRef => ({
    scope: e.scope,
    ...(e.scope === 'project' ? { projectId: e.projectId } : {}),
    folder: e.folder,
    slug: e.slug
  })
  return {
    id: 'snippets',
    label: 'Snippets',
    placeholder: 'Search snippets…',
    emptyText: 'No snippet matches',
    search(query) {
      const q = query.trim().toLowerCase()
      return all()
        .filter(
          (s) => !q || s.name.toLowerCase().includes(q) || s.firstLine.toLowerCase().includes(q)
        )
        .map((s) => ({
          id: `${s.scope}:${s.folder ?? ''}/${s.slug}`,
          title: s.name,
          hint: s.firstLine.slice(0, 60),
          icon: Code
        }))
    },
    async select(item, mods) {
      const entry = all().find((s) => `${s.scope}:${s.folder ?? ''}/${s.slug}` === item.id)
      if (!entry) return
      if (mods.alt) return deps.openSnippet(refOf(entry))
      const code = await window.electronAPI.snippetsRead(refOf(entry))
      if (mods.meta) deps.runSnippetCode(code, entry.name)
      else deps.insertSnippet(code)
    }
  }
}
