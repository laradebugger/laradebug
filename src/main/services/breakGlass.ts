import { app } from 'electron'
import { join } from 'path'
import { BreakGlassService, BreakGlassLog } from './BreakGlassService'
import { projectService } from './ProjectService'

export const breakGlassLog = new BreakGlassLog(() =>
  join(app.getPath('userData'), 'break-glass.log')
)

export const breakGlassService = new BreakGlassService(
  breakGlassLog,
  (projectPath) => projectService.getProjectByPath(projectPath)?.name ?? null
)
