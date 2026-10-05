import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import AttachMenu from './AttachMenu.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useProjectStore } from '../../stores/projectStore'

const api = {
  databaseGetColumns: vi.fn(async () => []),
  databaseGetForeignKeys: vi.fn(async () => [])
}

describe('AttachMenu', () => {
  beforeEach(() => {
    api.databaseGetColumns.mockClear()
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    window.electronAPI = new Proxy(api, {
      get: (t, k: string) =>
        k in t
          ? t[k as keyof typeof t]
          : k.startsWith('on')
            ? () => () => {}
            : vi.fn(async () => [])
    }) as never
    useProjectStore().projects = [{ id: 'p1', name: 'P', path: '/proj' }] as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('lists the drawer tables under + table…, filtered as you type, and attaches the one picked', async () => {
    const db = useDatabaseStore()
    db.setProjectPath('/proj')
    db.tables = [{ name: 'users' }, { name: 'sites' }, { name: 'servers' }]
    const w = mount(AttachMenu, { props: { open: true }, attachTo: '#app' })
    const overlay = document.getElementById('overlays')!
    const names = () =>
      [...overlay.querySelectorAll('[data-test^="attach-table-"]')].map((b) =>
        b.textContent!.trim()
      )
    expect(names()).toEqual(['users', 'sites', 'servers'])
    const filter = overlay.querySelector('[data-test="attach-tables-filter"]') as HTMLInputElement
    filter.value = 'se'
    filter.dispatchEvent(new Event('input', { bubbles: true }))
    await w.vm.$nextTick()
    expect(names()).toEqual(['users', 'servers'])
    ;(overlay.querySelector('[data-test="attach-table-servers"]') as HTMLButtonElement).click()
    await w.vm.$nextTick()
    expect(w.emitted('close')).toHaveLength(1)
    await new Promise((r) => setTimeout(r, 0))
    expect(api.databaseGetColumns).toHaveBeenCalledWith(
      '/proj',
      'servers',
      undefined,
      undefined,
      undefined
    )
  })
})
