import { Code } from 'lucide-vue-next'
import type { PaletteProvider } from '../composables/usePalette'
import { useSnippets } from '../composables/useSnippets'
import type { Snippet } from '../types'

export function snippetsProvider(deps: {
  insertCode: (code: string) => void
  openSnippetForEdit: (snippet: Snippet) => void
}): PaletteProvider {
  return {
    id: 'snippets',
    label: 'Snippets',
    placeholder: 'Search snippets…',
    emptyText: 'No snippet matches',
    search(query) {
      const { snippets, getFolderById } = useSnippets()
      const q = query.trim().toLowerCase()
      return snippets.value
        .filter((s) => !q || s.title.toLowerCase().includes(q) || s.code.toLowerCase().includes(q))
        .map((s) => ({
          id: String(s.id),
          title: s.title,
          subtitle: s.folderId ? getFolderById(s.folderId)?.name : undefined,
          hint: s.code.split('\n')[0].slice(0, 60),
          icon: Code
        }))
    },
    select(item, mods) {
      const snippet = useSnippets().snippets.value.find((s) => String(s.id) === item.id)
      if (!snippet) return
      if (mods.alt) deps.openSnippetForEdit(snippet)
      else deps.insertCode(snippet.code)
    }
  }
}
