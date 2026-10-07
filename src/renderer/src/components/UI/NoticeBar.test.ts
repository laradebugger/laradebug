import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import NoticeBar from './NoticeBar.vue'
import { useNoticeStore, notify } from '../../stores/noticeStore'

describe('NoticeBar', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('claims its scope, renders the notice as a live region and runs the action', async () => {
    const w = mount(NoticeBar, { props: { scope: 'database' } })
    const s = useNoticeStore()
    expect(s.mountedScopes.has('database')).toBe(true)
    const run = vi.fn()
    notify({
      kind: 'error',
      message: 'Commit failed',
      scope: 'database',
      action: { label: 'Retry', run }
    })
    await w.vm.$nextTick()
    expect(w.get('[role="alert"]').text()).toContain('Commit failed')
    await w.get('[data-test="action"]').trigger('click')
    expect(run).toHaveBeenCalled()
    expect(s.notices).toHaveLength(0)
    notify({ kind: 'success', message: 'Done', scope: 'database' })
    await w.vm.$nextTick()
    expect(w.get('[role="status"]').attributes('aria-live')).toBe('polite')
    await w.get('[aria-label="Dismiss"]').trigger('click')
    expect(s.notices).toHaveLength(0)
    w.unmount()
    expect(s.mountedScopes.has('database')).toBe(false)
  })

  it('releases its scope while inactive, so the notice goes to the line instead', async () => {
    const w = mount(NoticeBar, { props: { scope: 'sidebar', active: false } })
    const s = useNoticeStore()
    expect(s.mountedScopes.has('sidebar')).toBe(false)
    notify({ kind: 'error', message: 'Not a Laravel project', scope: 'sidebar' })
    expect(s.forLine.map((n) => n.message)).toEqual(['Not a Laravel project'])
    await w.setProps({ active: true })
    expect(s.mountedScopes.has('sidebar')).toBe(true)
    expect(s.forLine).toHaveLength(0)
    expect(w.text()).toContain('Not a Laravel project')
    await w.setProps({ active: false })
    expect(s.mountedScopes.has('sidebar')).toBe(false)
    w.unmount()
  })

  it('an action that posts the same notice again keeps the new one; a failing action still closes it', async () => {
    const w = mount(NoticeBar, { props: { scope: 'database' } })
    const s = useNoticeStore()
    const retry = {
      label: 'Retry',
      run: () => {
        notify({
          id: 'commit',
          kind: 'error',
          message: 'Still failing',
          scope: 'database',
          action: retry
        })
      }
    }
    notify({
      id: 'commit',
      kind: 'error',
      message: 'Commit failed',
      scope: 'database',
      action: retry
    })
    await w.vm.$nextTick()
    await w.get('[data-test="action"]').trigger('click')
    await w.vm.$nextTick()
    expect(s.notices.map((n) => n.message)).toEqual(['Still failing'])
    notify({
      id: 'other',
      kind: 'error',
      message: 'Broken',
      scope: 'database',
      action: { label: 'Retry', run: () => Promise.reject(new Error('x')) }
    })
    await w.vm.$nextTick()
    await w.get('[data-test="action"]').trigger('click')
    await new Promise((r) => setTimeout(r, 0))
    expect(s.notices.map((n) => n.message)).not.toContain('Broken')
  })
})
