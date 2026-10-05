import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import ActivityTab from './ActivityTab.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { newActivityTab } from '../../stores/database/tabs'

vi.mock('../../stores/database/activityTab', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../stores/database/activityTab')>()
  return { ...mod, loadActivity: vi.fn(async () => {}), cancelActivity: vi.fn() }
})
import { loadActivity, cancelActivity } from '../../stores/database/activityTab'

describe('ActivityTab', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    window.electronAPI = { saveDatabaseLayout: vi.fn(async () => {}) } as never
    vi.mocked(loadActivity).mockClear()
    const s = useDatabaseStore()
    s.setProjectPath('/p')
    s.tables = [
      { name: 'users', timestamps: ['created_at', 'updated_at'] },
      { name: 'migrations', timestamps: ['created_at'] },
      { name: 'orders', timestamps: ['updated_at'] }
    ] as never
    const tab = newActivityTab()
    s.tabs = [tab]
    s.activeTabId = tab.id
  })

  it('starts idle with a hint, and Load asks for the tables with timestamps', async () => {
    const w = mount(ActivityTab)
    expect(w.text()).toContain('Set a range and press Load')
    await w.get('[data-test="range-amount"]').setValue('3')
    await w.get('[data-test="load-activity"]').trigger('click')
    expect(loadActivity).toHaveBeenCalledTimes(1)
    const [, tab, tables] = vi.mocked(loadActivity).mock.calls[0]
    expect(tab.range).toBe(3)
    expect(tables).toEqual(['users', 'orders'])
  })

  it('shows the progress and Cancel while loading, the skipped tables with a retry, and the entries', async () => {
    const s = useDatabaseStore()
    const tab = s.activityTab!
    tab.status = 'loading'
    tab.progress = { done: 12, total: 38, ms: 1400 }
    const w = mount(ActivityTab)
    expect(w.get('[data-test="activity-progress"]').text()).toContain('12 of 38 tables')
    expect(w.get('[data-test="activity-progress"]').text()).toContain('1.4 s')
    await w.get('[data-test="cancel-activity"]').trigger('click')
    expect(cancelActivity).toHaveBeenCalled()
    tab.status = 'done'
    tab.skipped = [
      { table: 'logs', reason: 'slow' },
      { table: 'events', reason: 'slow' }
    ]
    tab.entries = [
      {
        tableName: 'users',
        recordId: 1281,
        eventType: 'created',
        timestamp: new Date().toISOString()
      }
    ]
    await nextTick()
    expect(w.get('[data-test="activity-skipped"]').text()).toContain('skipped 2 slow tables')
    await w.get('[data-test="retry-skipped"]').trigger('click')
    expect(vi.mocked(loadActivity).mock.calls.at(-1)?.[2]).toEqual(['logs', 'events'])
    const row = w.get('[data-test="activity-row"]')
    expect(row.text()).toContain('users')
    expect(row.text()).toContain('#1281')
    expect(row.text()).toContain('created')
    const navigate = vi.spyOn(s, 'navigateToRecord').mockImplementation(() => {})
    await row.trigger('click')
    expect(navigate).toHaveBeenCalledWith('users', 1281)
  })

  it('I6: the when column reads an ISO timestamp with its offset, whatever the machine zone', async () => {
    const s = useDatabaseStore()
    const tab = s.activityTab!
    tab.status = 'done'
    const twoMinutesAgo = new Date(Date.now() - 2 * 60_000)
    const iso = twoMinutesAgo.toISOString().replace(/\.\d{3}Z$/, '+00:00')
    tab.entries = [{ tableName: 'users', recordId: 1, eventType: 'updated', timestamp: iso }]
    const w = mount(ActivityTab)
    expect(w.get('[data-test="activity-row"]').text()).toContain('2 min ago')
  })
})
