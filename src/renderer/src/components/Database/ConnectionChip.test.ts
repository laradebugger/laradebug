import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import ConnectionChip from './ConnectionChip.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useSettingsStore } from '../../stores/settingsStore'

describe('ConnectionChip', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    window.electronAPI = {
      databaseGetConnectionInfo: vi.fn(async () => ({ driver: 'mysql', database: 'deployer' })),
      databaseGetTables: vi.fn(async () => []),
      saveDatabaseLayout: vi.fn(async () => {})
    } as never
    const s = useDatabaseStore()
    s.connectionInfo = { driver: 'mysql', database: 'deployer' }
    s.availableConnections = [
      {
        name: 'mysql',
        driver: 'mysql',
        database: 'deployer',
        connection: 'mysql',
        isLaravelConnection: true
      },
      {
        name: 'reporting',
        driver: 'pgsql',
        database: 'reports',
        connection: 'reporting',
        isLaravelConnection: true
      },
      {
        name: 'docker:db',
        driver: 'mysql',
        database: 'other',
        connection: 'mysql',
        isLaravelConnection: false
      }
    ]
    s.defaultConnectionName = 'mysql'
  })

  it('shows the database and driver, lists the Laravel connections, hides discovered ones without the flag', async () => {
    const w = mount(ConnectionChip)
    expect(w.text()).toContain('deployer')
    expect(w.text()).toContain('mysql')
    await w.get('[data-test="connection-chip"]').trigger('click')
    await nextTick()
    const menu = document.querySelector('#overlays [role="dialog"]')!
    expect(menu.textContent).toContain('reports')
    expect(menu.textContent).not.toContain('other')
    w.unmount()
  })

  it('lists discovered connections under a rule when the flag is on, and switches on pick', async () => {
    useSettingsStore().settings.featureFlags = { databaseConnectionSwitcher: true }
    const s = useDatabaseStore()
    const spy = vi.spyOn(s, 'switchConnection').mockResolvedValue()
    const w = mount(ConnectionChip)
    await w.get('[data-test="connection-chip"]').trigger('click')
    await nextTick()
    const menu = document.querySelector<HTMLElement>('#overlays [role="dialog"]')!
    expect(menu.textContent).toContain('other')
    menu.querySelector<HTMLElement>('[data-test="connection-reporting"]')!.click()
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ name: 'reporting' }))
    w.unmount()
  })

  it('shows a sqlite file by its name, with the path on hover', () => {
    const s = useDatabaseStore()
    s.connectionInfo = { driver: 'sqlite', database: '/Users/me/app/database/database.sqlite' }
    s.availableConnections = []
    const w = mount(ConnectionChip)
    expect(w.text()).toContain('database.sqlite')
    expect(w.text()).not.toContain('/Users/me')
    expect(w.get('[data-test="connection-chip"]').attributes('title')).toContain('/Users/me')
  })

  it('leaves out the stock connections that only mirror the default database, in a scrolling menu', async () => {
    const s = useDatabaseStore()
    s.availableConnections = [
      {
        name: 'mysql',
        driver: 'mysql',
        database: 'laravel',
        connection: 'mysql',
        isLaravelConnection: true
      },
      {
        name: 'sqlite',
        driver: 'sqlite',
        database: 'laravel',
        connection: 'sqlite',
        isLaravelConnection: true
      },
      {
        name: 'pgsql',
        driver: 'pgsql',
        database: 'laravel',
        connection: 'pgsql',
        isLaravelConnection: true
      },
      {
        name: 'reporting',
        driver: 'pgsql',
        database: 'reports',
        connection: 'reporting',
        isLaravelConnection: true
      },
      {
        name: 'replica',
        driver: 'mysql',
        database: 'laravel',
        connection: 'replica',
        isLaravelConnection: true
      }
    ]
    s.defaultConnectionName = 'mysql'
    const w = mount(ConnectionChip)
    await w.get('[data-test="connection-chip"]').trigger('click')
    await nextTick()
    const menu = document.querySelector<HTMLElement>('#overlays [role="menu"]')!
    const names = [...menu.querySelectorAll('[data-test^="connection-"]')].map((b) =>
      b.getAttribute('data-test')
    )
    expect(names).toEqual(['connection-mysql', 'connection-reporting', 'connection-replica'])
    expect(menu.className).toContain('overflow-y-auto')
    w.unmount()
  })
})
