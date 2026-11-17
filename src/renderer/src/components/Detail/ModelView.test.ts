import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { ValueNode } from '@shared/types'
import ModelView from './ModelView.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useModalStack } from '../../composables/useModalStack'
import { useNoticeStore } from '../../stores/noticeStore'

const node: Extract<ValueNode, { t: 'model' }> = {
  t: 'model',
  class: 'App\\Models\\User',
  id: 42,
  table: 'users',
  key: { name: 'id', value: 5 },
  exists: true,
  attributes: [
    { n: 'id', vis: 'public', v: { t: 'int', v: 5 } },
    { n: 'name', vis: 'public', v: { t: 'string', v: 'Ada L', len: 5 } },
    {
      n: 'created_at',
      vis: 'public',
      v: { t: 'date', class: 'Carbon', v: '2026-10-04T10:00:00+00:00', tz: 'UTC' }
    }
  ],
  casts: { created_at: 'datetime' },
  dirty: [{ name: 'name', original: { t: 'string', v: 'Ada', len: 3 } }],
  relations: [
    { name: 'posts', loaded: false },
    { name: 'team', loaded: true, v: { t: 'null' } }
  ]
}

describe('ModelView', () => {
  const api = { loadRelation: vi.fn() }
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = api as unknown as typeof window.electronAPI
    useProjectStore().projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    useProjectStore().activeProjectId = 'p1'
    useModalStack().closeAll()
  })

  it('lists attributes with casts, marks dirty ones and shows originals', () => {
    const w = mount(ModelView, { props: { node } })
    expect(w.text()).toContain('App\\Models\\User #5')
    expect(w.get('[data-test="attr-created_at"]').text()).toContain('datetime')
    expect(w.get('[data-test="attr-name"]').classes()).toContain('is-dirty')
    expect(w.get('[data-test="dirty-name"]').text()).toContain('Ada')
    expect(w.get('[data-test="dirty-name"]').text()).toContain('Ada L')
  })

  it('loads an unloaded relation and pushes it as a child detail', async () => {
    api.loadRelation.mockResolvedValue({
      t: 'collection',
      class: 'C',
      id: 1,
      items: [],
      count: 0,
      model: null
    })
    const w = mount(ModelView, { props: { node } })
    await w.get('[data-test="load-posts"]').trigger('click')
    await flushPromises()
    expect(api.loadRelation).toHaveBeenCalledWith(
      '/sites/shop',
      { class: 'App\\Models\\User', key: 5, relation: 'posts' },
      undefined
    )
    expect(useModalStack().modalStack.value[0]).toMatchObject({
      type: 'detail',
      panelType: 'output',
      title: 'User #5 · posts'
    })
  })

  it('says the row is gone when Load returns null', async () => {
    api.loadRelation.mockResolvedValue(null)
    const w = mount(ModelView, { props: { node } })
    await w.get('[data-test="load-posts"]').trigger('click')
    await flushPromises()
    expect(useNoticeStore().notices[0]).toMatchObject({ kind: 'warning', scope: 'output' })
    expect(useNoticeStore().notices[0].message).toContain('no longer exists')
  })

  it('reports a failed load without the IPC wrapper text', async () => {
    api.loadRelation.mockRejectedValue(
      new Error(
        "Error invoking remote method 'tinker:loadRelation': Error: SQLSTATE[HY000] no such table"
      )
    )
    const w = mount(ModelView, { props: { node } })
    await w.get('[data-test="load-posts"]').trigger('click')
    await flushPromises()
    expect(useNoticeStore().notices[0].message).toBe(
      'Could not load posts: SQLSTATE[HY000] no such table'
    )
  })

  it('opens the drawer on the row and closes the detail', async () => {
    const db = useDatabaseStore()
    db.navigateToRecord = vi.fn()
    useModalStack().pushDetailModal(
      'output',
      { content: '', format: 'php-dump', value: node },
      'Output #1',
      1
    )
    const w = mount(ModelView, { props: { node } })
    await w.get('[data-test="open-db"]').trigger('click')
    expect(db.isOpen).toBe(true)
    expect(db.navigateToRecord).toHaveBeenCalledWith('users', 5, 'id')
    expect(useModalStack().modalStack.value).toHaveLength(0)
  })
})
