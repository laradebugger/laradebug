import { describe, it, expect, vi, beforeEach } from 'vitest'
import { resetStores } from './mocks/mockElectronStore'
import { ProjectService } from '../ProjectService'
import type { Project } from '../../../shared/types'

vi.mock('electron-store', async () => ({
  default: (await import('./mocks/mockElectronStore')).MockElectronStore
}))

vi.mock('../../utils/phpResolver', () => ({
  resolvePhpPath: () => 'php'
}))

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: 'id-1',
    name: 'Shop',
    path: '/sites/shop',
    lastOpened: '2026-01-01T00:00:00.000Z',
    ...overrides
  }
}

describe('ProjectService.addProject', () => {
  let service: ProjectService

  beforeEach(() => {
    resetStores()
    service = new ProjectService()
  })

  it('adds a new project to the front of the list and returns it', () => {
    service.addProject(project({ id: 'id-1', path: '/sites/shop' }))

    const added = service.addProject(project({ id: 'id-2', name: 'Blog', path: '/sites/blog' }))

    expect(added.id).toBe('id-2')
    expect(service.getRecentProjects().map((p) => p.id)).toEqual(['id-2', 'id-1'])
  })

  it('keeps the id and environment settings when a listed folder is added again', () => {
    service.addProject(project({ id: 'id-1' }))
    service.updateProjectDocker('id-1', { executionMode: 'sail' })
    service.updateProjectSshConfigs('id-1', [
      {
        id: 'ssh-1',
        label: 'Staging',
        host: 'staging.example.com',
        port: 22,
        user: 'deploy',
        remotePath: '/var/www/shop',
        authMethod: 'agent',
        environment: 'staging'
      }
    ])

    const result = service.addProject(project({ id: 'fresh-id', laravelVersion: '12.1.0' }))

    const stored = service.getRecentProjects()
    expect(stored).toHaveLength(1)
    expect(result.id).toBe('id-1')
    expect(stored[0].id).toBe('id-1')
    expect(stored[0].docker).toEqual({ executionMode: 'sail' })
    expect(stored[0].sshConfigs).toHaveLength(1)
    expect(stored[0].laravelVersion).toBe('12.1.0')
  })
})

describe('ProjectService production switches', () => {
  beforeEach(() => resetStores())

  it('stores the switches, keeps them when the folder is added again, and validates them', () => {
    const service = new ProjectService()
    service.addProject(project())
    service.updateProjectProduction('id-1', { treatAs: true, allowWrites: false })
    service.addProject(project({ id: 'fresh-id' }))
    expect(service.getRecentProjects()[0].production).toEqual({ treatAs: true, allowWrites: false })
    service.updateProjectProduction('id-1', { treatAs: 'yes', allowWrites: 1 } as never)
    expect(service.getRecentProjects()[0].production).toEqual({
      treatAs: false,
      allowWrites: false
    })
    expect(() =>
      service.updateProjectProduction('nope', { treatAs: true, allowWrites: true })
    ).toThrow()
  })
})

describe('ProjectService opened, versions, exists', () => {
  let service: ProjectService

  beforeEach(() => {
    resetStores()
    service = new ProjectService()
    service.addProject(project({ path: process.cwd() }))
  })

  it('stamps lastOpened', () => {
    const at = service.markOpened('id-1')
    expect(service.getProjectById('id-1')?.lastOpened).toBe(at)
  })

  it('writes the versions it is given and keeps the rest', () => {
    service.setVersions('id-1', { php: '8.4.2' })
    expect(service.getProjectById('id-1')).toMatchObject({ phpVersion: '8.4.2', name: 'Shop' })
  })

  it('exists is true for a folder that is there, false for a gone one or an unknown id', () => {
    expect(service.exists('id-1')).toBe(true)
    service.addProject(project({ id: 'id-2', path: '/no/such/folder' }))
    expect(service.exists('id-2')).toBe(false)
    expect(service.exists('nope')).toBe(false)
  })
})

describe('ProjectService.icon', () => {
  let service: ProjectService
  let dir: string

  beforeEach(async () => {
    resetStores()
    service = new ProjectService()
    const { mkdtempSync, mkdirSync } = await import('fs')
    const { tmpdir } = await import('os')
    const { join } = await import('path')
    dir = mkdtempSync(join(tmpdir(), 'ld-icon-'))
    mkdirSync(join(dir, 'public'))
    service.addProject(project({ path: dir }))
  })

  async function put(name: string, data: string | Buffer): Promise<void> {
    const { writeFileSync } = await import('fs')
    const { join } = await import('path')
    writeFileSync(join(dir, 'public', name), data)
  }

  it('returns the svg first, as a data URL', async () => {
    await put('favicon.ico', Buffer.from([0, 0, 1, 0]))
    await put('favicon.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>')
    const url = await service.icon('id-1')
    expect(url?.startsWith('data:image/svg+xml;base64,')).toBe(true)
  })

  it('falls back to png, then ico', async () => {
    await put('favicon.ico', Buffer.from([0, 0, 1, 0]))
    expect((await service.icon('id-1'))?.startsWith('data:image/x-icon;base64,')).toBe(true)
    await put('favicon.png', Buffer.from([137, 80, 78, 71]))
    expect((await service.icon('id-1'))?.startsWith('data:image/png;base64,')).toBe(true)
  })

  it('returns null with no favicon, an unknown id, or a file over 256 KB', async () => {
    expect(await service.icon('id-1')).toBeNull()
    expect(await service.icon('nope')).toBeNull()
    await put('favicon.ico', Buffer.alloc(300 * 1024))
    expect(await service.icon('id-1')).toBeNull()
  })
})
