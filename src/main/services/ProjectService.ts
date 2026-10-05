import * as fs from 'fs/promises'
import { existsSync } from 'fs'
import * as path from 'path'
import { spawn } from 'child_process'
import Store from 'electron-store'
import {
  Project,
  ValidationResult,
  DockerSettings,
  SshConfig,
  ProductionSettings
} from '../../shared/types'
import { resolvePhpPath } from '../utils/phpResolver'

interface StoreSchema {
  projects: Project[]
}

export class ProjectService {
  private store: Store<StoreSchema>

  constructor() {
    this.store = new Store<StoreSchema>({
      name: 'projects',
      defaults: {
        projects: []
      }
    })
  }

  async validateProject(projectPath: string): Promise<ValidationResult> {
    const errors: string[] = []

    // Check required files
    const requiredFiles = ['artisan', 'composer.json', 'vendor/autoload.php']

    for (const file of requiredFiles) {
      const filePath = path.join(projectPath, file)
      try {
        await fs.access(filePath)
      } catch {
        errors.push(`Missing: ${file}`)
      }
    }

    // Check for Laravel framework
    const laravelPath = path.join(projectPath, 'vendor/laravel/framework')
    try {
      await fs.access(laravelPath)
    } catch {
      errors.push('Not a Laravel project (vendor/laravel/framework not found)')
    }

    if (errors.length > 0) {
      return { valid: false, errors }
    }

    // Read composer.json for project info
    let composerJson: any = {}
    try {
      const composerContent = await fs.readFile(path.join(projectPath, 'composer.json'), 'utf-8')
      composerJson = JSON.parse(composerContent)
    } catch (e) {
      errors.push('Failed to read composer.json')
    }

    // Check for Laravel Tinker
    const hasTinker =
      composerJson.require?.['laravel/tinker'] || composerJson['require-dev']?.['laravel/tinker']

    if (!hasTinker) {
      // Check if it's in vendor anyway
      const tinkerPath = path.join(projectPath, 'vendor/laravel/tinker')
      try {
        await fs.access(tinkerPath)
      } catch {
        errors.push('Laravel Tinker not installed. Run: composer require laravel/tinker')
      }
    }

    if (errors.length > 0) {
      return { valid: false, errors }
    }

    // Get versions
    const laravelVersion = composerJson.require?.['laravel/framework'] || 'unknown'
    const phpVersion = await this.getPhpVersion(projectPath)

    // Check for debugger packages (spatie/laravel-ray or laradumps/laradumps)
    const hasDebugger =
      !!composerJson.require?.['spatie/laravel-ray'] ||
      !!composerJson['require-dev']?.['spatie/laravel-ray'] ||
      !!composerJson.require?.['laradumps/laradumps'] ||
      !!composerJson['require-dev']?.['laradumps/laradumps']

    // Use directory name, capitalized (e.g., "laravel" -> "Laravel")
    const dirName = path.basename(projectPath)
    const projectName = dirName.charAt(0).toUpperCase() + dirName.slice(1)

    return {
      valid: true,
      errors: [],
      projectInfo: {
        name: projectName,
        laravelVersion,
        phpVersion,
        hasDebugger
      }
    }
  }

  async checkDebuggerInstalled(projectPath: string): Promise<boolean> {
    try {
      const composerContent = await fs.readFile(path.join(projectPath, 'composer.json'), 'utf-8')
      const composerJson = JSON.parse(composerContent)
      return (
        !!composerJson.require?.['spatie/laravel-ray'] ||
        !!composerJson['require-dev']?.['spatie/laravel-ray'] ||
        !!composerJson.require?.['laradumps/laradumps'] ||
        !!composerJson['require-dev']?.['laradumps/laradumps']
      )
    } catch {
      return false
    }
  }

  private getPhpVersion(projectPath: string): Promise<string> {
    return new Promise((resolve) => {
      const proc = spawn(resolvePhpPath(), ['-v'], { cwd: projectPath })
      let output = ''

      proc.stdout.on('data', (data) => {
        output += data.toString()
      })

      proc.on('close', () => {
        const match = output.match(/PHP (\d+\.\d+\.\d+)/)
        resolve(match ? match[1] : 'unknown')
      })

      proc.on('error', () => {
        resolve('unknown')
      })
    })
  }

  getRecentProjects(): Project[] {
    return this.store.get('projects', [])
  }

  /**
   * Add a project, or refresh the entry when its folder is already listed.
   * Returns the stored project, which keeps its original id.
   */
  addProject(project: Project): Project {
    const projects = this.getRecentProjects()
    const existingIndex = projects.findIndex((p) => p.path === project.path)
    const lastOpened = new Date().toISOString()
    let stored: Project

    if (existingIndex >= 0) {
      // Keep the id and the Docker/SSH settings; history and saved code hang off the id
      const existing = projects[existingIndex]
      stored = {
        ...existing,
        name: project.name,
        laravelVersion: project.laravelVersion ?? existing.laravelVersion,
        phpVersion: project.phpVersion ?? existing.phpVersion,
        lastOpened
      }
      projects[existingIndex] = stored
    } else {
      // Add new project at the beginning
      stored = { ...project, lastOpened }
      projects.unshift(stored)
    }

    // Keep only last 20 projects
    this.store.set('projects', projects.slice(0, 20))
    return stored
  }

  removeProject(projectId: string): void {
    const projects = this.getRecentProjects()
    this.store.set(
      'projects',
      projects.filter((p) => p.id !== projectId)
    )
  }

  /**
   * Get a project by its ID
   */
  getProjectById(projectId: string): Project | null {
    const projects = this.getRecentProjects()
    return projects.find((p) => p.id === projectId) ?? null
  }

  /**
   * Get a project by its path
   */
  getProjectByPath(projectPath: string): Project | null {
    const projects = this.getRecentProjects()
    return projects.find((p) => p.path === projectPath) ?? null
  }

  /**
   * Update Docker settings for a project
   */
  updateProjectDocker(projectId: string, docker: DockerSettings | undefined): void {
    const projects = this.getRecentProjects()
    const projectIndex = projects.findIndex((p) => p.id === projectId)

    if (projectIndex === -1) {
      throw new Error(`Project not found: ${projectId}`)
    }

    projects[projectIndex] = {
      ...projects[projectIndex],
      docker
    }

    this.store.set('projects', projects)
  }

  /**
   * Update SSH configs for a project
   */
  /** The production switches; anything but true is false */
  updateProjectProduction(projectId: string, production: ProductionSettings): void {
    const projects = this.getRecentProjects()
    const projectIndex = projects.findIndex((p) => p.id === projectId)
    if (projectIndex === -1) {
      throw new Error(`Project not found: ${projectId}`)
    }
    projects[projectIndex] = {
      ...projects[projectIndex],
      production: {
        treatAs: production?.treatAs === true,
        allowWrites: production?.allowWrites === true
      }
    }
    this.store.set('projects', projects)
  }

  updateProjectSshConfigs(projectId: string, configs: SshConfig[] | undefined): void {
    const projects = this.getRecentProjects()
    const projectIndex = projects.findIndex((p) => p.id === projectId)

    if (projectIndex === -1) {
      throw new Error(`Project not found: ${projectId}`)
    }

    projects[projectIndex] = {
      ...projects[projectIndex],
      sshConfigs: configs
    }

    this.store.set('projects', projects)
  }

  /**
   * Update a project
   */
  updateProject(projectId: string, updates: Partial<Project>): void {
    const projects = this.getRecentProjects()
    const projectIndex = projects.findIndex((p) => p.id === projectId)

    if (projectIndex === -1) {
      throw new Error(`Project not found: ${projectId}`)
    }

    projects[projectIndex] = {
      ...projects[projectIndex],
      ...updates
    }

    this.store.set('projects', projects)
  }

  /** When it was last opened, for the welcome page's order */
  markOpened(projectId: string): string {
    const at = new Date().toISOString()
    this.updateProject(projectId, { lastOpened: at })
    return at
  }

  /** The versions a project info read found, so a closed project shows current ones */
  setVersions(projectId: string, v: { php?: string; laravel?: string }): void {
    const updates: Partial<Project> = {}
    if (v.php) updates.phpVersion = v.php
    if (v.laravel) updates.laravelVersion = v.laravel
    if (Object.keys(updates).length) this.updateProject(projectId, updates)
  }

  /**
   * The project's own favicon as a data URL, for the welcome page: public/favicon.svg, .png or
   * .ico, whichever comes first; null when there is none or it is over 256 KB. Only these three
   * fixed files are read, by id.
   */
  async icon(projectId: string): Promise<string | null> {
    const p = this.getProjectById(projectId)
    if (!p) return null
    const kinds: [string, string][] = [
      ['favicon.svg', 'image/svg+xml'],
      ['favicon.png', 'image/png'],
      ['favicon.ico', 'image/x-icon']
    ]
    for (const [name, mime] of kinds) {
      const file = path.join(p.path, 'public', name)
      try {
        const stat = await fs.stat(file)
        if (!stat.isFile()) continue
        if (stat.size > 256 * 1024) return null
        return `data:${mime};base64,${(await fs.readFile(file)).toString('base64')}`
      } catch {
        // not there: try the next
      }
    }
    return null
  }

  /** Whether the stored project's folder is still there (by id: no path from the renderer) */
  exists(projectId: string): boolean {
    const p = this.getProjectById(projectId)
    return !!p && existsSync(p.path)
  }
}

export const projectService = new ProjectService()
