import { File } from 'lucide-vue-next'
import type { PaletteProvider, PaletteItem } from '../composables/usePalette'
import { useFileStore } from '../stores/fileStore'

export const filesProvider: PaletteProvider = {
  id: 'files',
  label: 'Files',
  placeholder: 'Search files…',
  emptyText: 'No file matches',
  async search(query): Promise<PaletteItem[]> {
    const files = useFileStore()
    const root = files.currentProjectPath
    if (!query.trim() || !root) return []
    const results = await window.electronAPI.searchFiles(root, query)
    return results.map((r) => ({
      id: r.path,
      title: r.name,
      subtitle: r.path.startsWith(root + '/') ? r.path.slice(root.length + 1) : r.path,
      icon: File
    }))
  },
  select(item) {
    void useFileStore().openFile(item.id)
  }
}
