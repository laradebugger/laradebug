import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import EnvironmentPage from './EnvironmentPage.vue'
import DatabasePage from './DatabasePage.vue'
import RemoteServersPage from './RemoteServersPage.vue'
import { useProjectStore } from '../../../stores/projectStore'
import { useConfirm } from '../../../composables/useConfirm'
import type { Project } from '@shared/types'

const updateProjectDocker = vi.fn()
const updateProjectSshConfigs = vi.fn()
const testDockerConnection = vi.fn()
const testSshConnection = vi.fn()

function project(over: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    name: 'deployer',
    path: '/sites/deployer',
    lastOpened: 0,
    ...over
  } as Project
}

function setup(p: Project): ReturnType<typeof useProjectStore> {
  const store = useProjectStore()
  store.projects = [p]
  store.activeProjectId = p.id
  return store
}

beforeEach(() => {
  setActivePinia(createPinia())
  updateProjectDocker.mockReset().mockResolvedValue(undefined)
  updateProjectSshConfigs.mockReset().mockResolvedValue(undefined)
  testDockerConnection
    .mockReset()
    .mockResolvedValue({ success: true, phpVersion: '8.3', laravelVersion: '11' })
  testSshConnection.mockReset().mockResolvedValue({
    connected: true,
    artisanFound: true,
    phpVersion: '8.2',
    laravelVersion: '10'
  })
  window.electronAPI = {
    updateProjectDocker,
    updateProjectSshConfigs,
    testDockerConnection,
    testSshConnection,
    detectDocker: vi.fn().mockResolvedValue({
      hasSail: true,
      sailServiceName: 'laravel.test',
      hasDockerCompose: true,
      dockerComposeFiles: ['compose.yaml'],
      services: ['laravel.test', 'mysql'],
      defaultService: 'laravel.test'
    }),
    discoverPhpVersions: vi
      .fn()
      .mockResolvedValue([
        { path: '/herd/php83', version: '8.3', label: 'PHP 8.3 (Herd)', isDefault: true }
      ]),
    getSshConfigHosts: vi.fn().mockResolvedValue([]),
    getProjects: vi.fn().mockResolvedValue([]),
    selectFile: vi.fn()
  } as never
})

describe('Environment page', () => {
  it('a mode card saves only the mode', async () => {
    setup(project({ docker: { executionMode: 'local', dbPort: 33060 } }))
    const w = mount(EnvironmentPage)
    await flushPromises()
    await w.get('[data-test="mode-docker"]').trigger('click')
    expect(updateProjectDocker).toHaveBeenCalledWith('p1', {
      executionMode: 'docker',
      dbPort: 33060
    })
  })

  it('a field saves on blur with only that field', async () => {
    const store = setup(project({ docker: { executionMode: 'docker', dbHost: 'db' } }))
    const spy = vi.spyOn(store, 'updateDocker')
    const w = mount(EnvironmentPage)
    await flushPromises()
    const input = w.get('input[aria-label="Container name"]')
    await input.setValue('app-1')
    expect(spy).not.toHaveBeenCalled()
    await input.trigger('blur')
    expect(spy).toHaveBeenCalledWith('p1', { containerName: 'app-1' })
  })

  it('an empty container name in Docker mode is refused', async () => {
    const store = setup(project({ docker: { executionMode: 'docker', containerName: 'app-1' } }))
    const spy = vi.spyOn(store, 'updateDocker')
    const w = mount(EnvironmentPage)
    await flushPromises()
    const input = w.get('input[aria-label="Container name"]')
    await input.setValue('')
    await input.trigger('blur')
    expect(spy).not.toHaveBeenCalled()
    expect(w.find('[data-test="pref-error"]').exists()).toBe(true)
  })

  it('the local PHP choice saves its path, and system default clears it', async () => {
    const store = setup(project({ docker: { executionMode: 'local' } }))
    const spy = vi.spyOn(store, 'updateDocker')
    const w = mount(EnvironmentPage)
    await flushPromises()
    const select = w.get('select[aria-label="PHP version"]')
    await select.setValue('/herd/php83')
    expect(spy).toHaveBeenLastCalledWith('p1', { localPhpPath: '/herd/php83' })
    await select.setValue('')
    expect(spy).toHaveBeenLastCalledWith('p1', { localPhpPath: undefined })
  })

  it('tests the saved settings', async () => {
    setup(project({ docker: { executionMode: 'docker', containerName: 'app-1' } }))
    const w = mount(EnvironmentPage)
    await flushPromises()
    await w.get('[data-test="env-test"]').trigger('click')
    await flushPromises()
    expect(testDockerConnection).toHaveBeenCalledWith('/sites/deployer', {
      executionMode: 'docker',
      containerName: 'app-1'
    })
    expect(w.get('[data-test="env-test-result"]').text()).toContain('PHP 8.3')
  })

  it('reset goes back to local and keeps the database overrides', async () => {
    const store = setup(
      project({ docker: { executionMode: 'docker', containerName: 'x', dbHost: 'db' } })
    )
    const w = mount(EnvironmentPage)
    await flushPromises()
    await (w.vm as unknown as { reset: () => Promise<void> }).reset()
    expect(store.activeProject?.docker).toEqual({ executionMode: 'local', dbHost: 'db' })
  })
})

describe('Database page', () => {
  it('saves the host on blur, and clearing it saves undefined', async () => {
    const store = setup(project({ docker: { executionMode: 'local' } }))
    const spy = vi.spyOn(store, 'updateDocker')
    const w = mount(DatabasePage)
    const host = w.get('input[aria-label="DB host"]')
    await host.setValue('host.docker.internal')
    await host.trigger('blur')
    expect(spy).toHaveBeenLastCalledWith('p1', { dbHost: 'host.docker.internal' })
    await host.setValue('')
    await host.trigger('blur')
    expect(spy).toHaveBeenLastCalledWith('p1', { dbHost: undefined })
  })

  it('a host with shell characters is refused', async () => {
    const store = setup(project())
    const spy = vi.spyOn(store, 'updateDocker')
    const w = mount(DatabasePage)
    const host = w.get('input[aria-label="DB host"]')
    await host.setValue('db; rm -rf /')
    await host.trigger('blur')
    expect(spy).not.toHaveBeenCalled()
    expect(w.find('[data-test="pref-error"]').exists()).toBe(true)
  })

  it('a port of 70000 shows an error and is not saved; clearing saves undefined', async () => {
    const store = setup(project({ docker: { executionMode: 'local', dbPort: 3306 } }))
    const spy = vi.spyOn(store, 'updateDocker')
    const w = mount(DatabasePage)
    const port = w.get('input[aria-label="DB port"]')
    await port.setValue('70000')
    await port.trigger('blur')
    expect(spy).not.toHaveBeenCalled()
    expect(w.get('[data-test="pref-error"]').text()).toContain('65535')
    await port.setValue('33060')
    await port.trigger('blur')
    expect(spy).toHaveBeenLastCalledWith('p1', { dbPort: 33060 })
    await port.setValue('')
    await port.trigger('blur')
    expect(spy).toHaveBeenLastCalledWith('p1', { dbPort: undefined })
  })

  it('after Environment, the project keeps its local PHP choice', async () => {
    const store = setup(project({ docker: { executionMode: 'local' } }))
    const env = mount(EnvironmentPage)
    await flushPromises()
    await env.get('select[aria-label="PHP version"]').setValue('/herd/php83')
    await flushPromises()
    env.unmount()
    const db = mount(DatabasePage)
    await db.get('input[aria-label="DB port"]').setValue('33060')
    await db.get('input[aria-label="DB port"]').trigger('blur')
    await flushPromises()
    expect(store.activeProject?.docker).toEqual({
      executionMode: 'local',
      localPhpPath: '/herd/php83',
      dbPort: 33060
    })
    expect(updateProjectDocker).toHaveBeenLastCalledWith('p1', {
      executionMode: 'local',
      localPhpPath: '/herd/php83',
      dbPort: 33060
    })
  })

  it('reset clears only the overrides', async () => {
    const store = setup(project({ docker: { executionMode: 'sail', dbHost: 'db', dbPort: 3307 } }))
    const w = mount(DatabasePage)
    await (w.vm as unknown as { reset: () => Promise<void> }).reset()
    expect(store.activeProject?.docker).toEqual({ executionMode: 'sail' })
  })
})

describe('Remote servers page', () => {
  const server = {
    id: 's1',
    label: 'prod',
    environment: 'production' as const,
    host: 'example.com',
    port: 22,
    user: 'forge',
    authMethod: 'agent' as const,
    remotePath: '/home/forge/app/current',
    remotePhpPath: 'php'
  }

  it('lists the servers', async () => {
    setup(project({ sshConfigs: [server] }))
    const w = mount(RemoteServersPage)
    await flushPromises()
    expect(w.text()).toContain('prod')
    expect(w.text()).toContain('forge@example.com:22')
  })

  it('adds a server', async () => {
    setup(project())
    const w = mount(RemoteServersPage)
    await flushPromises()
    await w.get('[data-test="remote-add"]').trigger('click')
    await w.get('input[aria-label="Host"]').setValue('staging.example.com')
    await w.get('input[aria-label="Username"]').setValue('deploy')
    await w.get('input[aria-label="Remote project path"]').setValue('/var/www/app')
    await w.get('[data-test="remote-save"]').trigger('click')
    await flushPromises()
    expect(updateProjectSshConfigs).toHaveBeenCalledWith('p1', [
      expect.objectContaining({ host: 'staging.example.com', user: 'deploy', port: 22 })
    ])
    expect(w.find('[data-test="remote-add"]').exists()).toBe(true)
  })

  it('edits a server in place', async () => {
    setup(project({ sshConfigs: [server] }))
    const w = mount(RemoteServersPage)
    await flushPromises()
    await w.get('[data-test="remote-edit"]').trigger('click')
    await w.get('input[aria-label="Username"]').setValue('root')
    await w.get('[data-test="remote-save"]').trigger('click')
    await flushPromises()
    expect(updateProjectSshConfigs).toHaveBeenCalledWith('p1', [
      expect.objectContaining({ id: 's1', user: 'root' })
    ])
  })

  it('deletes a server only after confirm', async () => {
    setup(project({ sshConfigs: [server] }))
    const confirm = useConfirm()
    const w = mount(RemoteServersPage)
    await flushPromises()
    await w.get('[data-test="remote-delete"]').trigger('click')
    await flushPromises()
    expect(updateProjectSshConfigs).not.toHaveBeenCalled()
    expect(confirm.current.value?.destructive).toBe(true)
    confirm.answer(true)
    await flushPromises()
    expect(updateProjectSshConfigs).toHaveBeenCalledWith('p1', undefined)
  })

  it('tests a connection from the form', async () => {
    setup(project({ sshConfigs: [server] }))
    const w = mount(RemoteServersPage)
    await flushPromises()
    await w.get('[data-test="remote-edit"]').trigger('click')
    await w.get('[data-test="remote-test"]').trigger('click')
    await flushPromises()
    expect(testSshConnection).toHaveBeenCalledWith(
      expect.objectContaining({ host: 'example.com', user: 'forge' })
    )
    expect(w.text()).toContain('PHP 8.2')
  })
})

describe('review fixes', () => {
  it('Docker mode with no container says so straight away', async () => {
    setup(project({ docker: { executionMode: 'docker' } }))
    const w = mount(EnvironmentPage)
    await flushPromises()
    expect(w.get('[data-pref="containerName"] [data-test="pref-error"]').text()).toContain(
      'container name'
    )
  })

  it('in a container, the DB overrides are named, with a warning for a host-only address', async () => {
    setup(
      project({ docker: { executionMode: 'docker-compose', dbHost: '127.0.0.1', dbPort: 33060 } })
    )
    const w = mount(EnvironmentPage)
    await flushPromises()
    const note = w.get('[data-test="env-db-note"]').text()
    expect(note).toContain('127.0.0.1:33060')
    expect(note).toContain('inside the container')
  })

  it('locally, or without overrides, there is no DB note', async () => {
    setup(project({ docker: { executionMode: 'local', dbHost: '127.0.0.1' } }))
    const w = mount(EnvironmentPage)
    await flushPromises()
    expect(w.find('[data-test="env-db-note"]').exists()).toBe(false)
  })

  it('the Database page says the overrides go into the container, and not that Pail uses them', () => {
    setup(project())
    const text = mount(DatabasePage).text()
    expect(text).toContain('inside the container')
    expect(text).not.toContain('Pail')
  })
})
