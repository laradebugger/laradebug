import { reactive } from 'vue'
import type { Project, RunHistoryEntry } from '@shared/types'

export interface ProjectDetail {
  branch: string | null | undefined // undefined while loading, null when there is none
  exists: boolean
  runs: RunHistoryEntry[]
  icon: string | null
}

/**
 * What a project preview shows beyond the stored project: its branch, whether its folder is
 * there, its last three runs and its favicon. Looked up for one project at a time; an answer
 * that a newer load has overtaken is dropped, and a failed lookup never blocks anything.
 */
export function useProjectDetail() {
  const detail = reactive<ProjectDetail>({ branch: undefined, exists: true, runs: [], icon: null })
  let token = 0

  // withIcon: false when the caller already holds the favicons (the welcome page reads them per row).
  // settleMs: wait first, so holding ↓ through a list spawns git only where it stops
  async function load(
    project: Project | null | undefined,
    withIcon = true,
    settleMs = 0
  ): Promise<void> {
    const mine = ++token
    detail.branch = undefined
    detail.exists = true
    detail.runs = []
    detail.icon = null
    if (!project) return
    if (settleMs > 0) {
      await new Promise((r) => setTimeout(r, settleMs))
      if (mine !== token) return
    }
    const [branch, exists, runs, icon] = await Promise.allSettled([
      window.electronAPI.gitBranch(project.path),
      window.electronAPI.projectExists(project.id),
      window.electronAPI.getRunHistory(project.id),
      withIcon ? window.electronAPI.projectIcon(project.id) : Promise.resolve(null)
    ])
    if (mine !== token) return
    detail.branch = branch.status === 'fulfilled' ? branch.value : null
    detail.exists = exists.status === 'fulfilled' ? exists.value : true
    detail.runs =
      runs.status === 'fulfilled' && Array.isArray(runs.value) ? runs.value.slice(0, 3) : []
    detail.icon = icon.status === 'fulfilled' ? icon.value : null
  }

  return { detail, load }
}
