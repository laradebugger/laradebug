import { usePalette } from '../composables/usePalette'
import { filesProvider } from './files'
import { snippetsProvider } from './snippets'
import { projectsProvider } from './projects'
import { historyProvider } from './history'
import { capturesProvider } from './captures'
import type { Snippet } from '../types'

export function registerPaletteProviders(deps: {
  insertCode: (code: string) => void
  openSnippetForEdit: (snippet: Snippet) => void
  loadHistory: (code: string) => void
  clearHistory: () => void | Promise<void>
}): () => void {
  const palette = usePalette()
  const offs = [
    palette.register(filesProvider),
    palette.register(snippetsProvider(deps)),
    palette.register(projectsProvider),
    palette.register(historyProvider(deps.loadHistory, deps.clearHistory)),
    palette.register(capturesProvider)
  ]
  return () => offs.forEach((off) => off())
}
