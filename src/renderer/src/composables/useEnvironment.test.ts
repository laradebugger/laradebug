import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useEnvironment } from './useEnvironment'
import { useProjectStore } from '../stores/projectStore'
import { useSessionStore } from '../stores/sessionStore'

const info = {
  php: '8.3',
  laravel: '12',
  connection: 'mysql',
  database: 'shop',
  environment: 'local',
  host: '127.0.0.1'
}

describe('useEnvironment', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = new Proxy({}, { get: () => () => () => {} }) as never
    const projects = useProjectStore()
    projects.projects = [
      {
        id: 'p1',
        name: 'Shop',
        path: '/shop',
        sshConfigs: [
          {
            id: 'live',
            label: 'Live',
            host: 'shop.example.com',
            port: 22,
            user: 'deploy',
            remotePath: '/var/www',
            authMethod: 'agent',
            environment: 'production'
          }
        ]
      }
    ] as never
    projects.activeProjectId = 'p1'
    useSessionStore().setActiveProject('p1')
  })

  it('has nothing to say before the project info arrives, and names it after', () => {
    const env = useEnvironment()
    expect(env.value).toBeNull()
    useSessionStore().setProjectInfo('p1', info, 'ready')
    expect(env.value).toEqual({ name: 'local', production: false, reasons: [] })
  })

  it('takes APP_ENV, the SSH target and the project switch into account', () => {
    const env = useEnvironment()
    const session = useSessionStore()
    session.setProjectInfo('p1', { ...info, environment: 'production' }, 'ready')
    expect(env.value?.production).toBe(true)
    session.setProjectInfo('p1', info, 'ready')
    session.setExecutionTarget('p1', 'live')
    expect(env.value?.reasons).toEqual(['the SSH target is production'])
    session.setExecutionTarget('p1', 'local')
    useProjectStore().projects[0].production = { treatAs: true, allowWrites: false }
    expect(env.value?.reasons).toEqual(['the project is marked production'])
  })

  it('counts a project info that could not be read as unknown', () => {
    const env = useEnvironment()
    useSessionStore().setProjectInfo('p1', null, 'failed')
    expect(env.value).toMatchObject({ name: 'unknown', production: true })
  })
})
