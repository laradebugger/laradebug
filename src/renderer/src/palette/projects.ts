import { FolderCode, Plus } from 'lucide-vue-next'
import type { PaletteProvider } from '../composables/usePalette'
import { useProjectStore } from '../stores/projectStore'
import { useFileStore } from '../stores/fileStore'

const ADD = '__add__'

export const projectsProvider: PaletteProvider = {
  id: 'projects',
  label: 'Projects',
  placeholder: 'Switch project…',
  emptyText: 'No project matches',
  search(query) {
    const q = query.trim().toLowerCase()
    const projects = useProjectStore().projects.filter(
      (p) => !q || p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q)
    )
    return [
      ...projects.map((p) => ({ id: p.id, title: p.name, subtitle: p.path, icon: FolderCode })),
      { id: ADD, title: 'Add Laravel project…', icon: Plus }
    ]
  },
  async select(item) {
    const projects = useProjectStore()
    const files = useFileStore()
    if (item.id === ADD) {
      await projects.selectProject()
      return
    }
    const project = projects.projects.find((p) => p.id === item.id)
    if (!project || project.id === projects.activeProjectId) return
    if (!(await files.confirmDiscardChanges('switch project'))) return
    files.reset()
    projects.setActiveProject(project)
  }
}
