import type { Project } from '@shared/types'

/**
 * Projects newest first by lastOpened. A project without a usable date sorts last, and ties go
 * by name, so the order never shuffles between renders.
 */
export function byRecent(
  a: Pick<Project, 'name' | 'lastOpened'>,
  b: Pick<Project, 'name' | 'lastOpened'>
): number {
  const ta = Date.parse(a.lastOpened ?? '')
  const tb = Date.parse(b.lastOpened ?? '')
  const va = Number.isNaN(ta) ? -Infinity : ta
  const vb = Number.isNaN(tb) ? -Infinity : tb
  if (va !== vb) return vb > va ? 1 : -1
  return a.name.localeCompare(b.name)
}
