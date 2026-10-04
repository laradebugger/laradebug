import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useDatabaseStore } from './databaseStore'
import type { ColumnInfo } from '@shared/types'
import { useNoticeStore } from './noticeStore'

const api: Record<string, ReturnType<typeof vi.fn>> = {
  databaseGetColumns: vi.fn(),
  databaseGetForeignKeys: vi.fn(),
  databaseGetData: vi.fn()
}

const idColumn: ColumnInfo = {
  name: 'id',
  type: 'bigint',
  nullable: false,
  default: null,
  isPrimary: true
}

describe('databaseStore.navigateToRecord', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = api as unknown as typeof window.electronAPI
    api.databaseGetColumns.mockResolvedValue([idColumn])
    api.databaseGetForeignKeys.mockResolvedValue([])
    api.databaseGetData.mockResolvedValue({
      columns: ['id'],
      rows: [{ id: 9 }],
      total: 1,
      page: 1,
      perPage: 25,
      executionTime: 1,
      sql: ''
    })
  })

  function storeShowingPosts() {
    const store = useDatabaseStore()
    store.setProjectPath('/sites/shop')
    store.selectedTable = 'posts'
    store.columns = [idColumn]
    store.rows = [{ id: 5, user_id: 9 }]
    return store
  }

  it('does not carry a pending delete over to the table it jumps to', () => {
    const store = storeShowingPosts()
    store.markForDeletion(['{"id":5}'])
    expect(store.pendingChangeCount).toBe(1)

    store.navigateToRecord('users', 9, 'id')

    expect(store.selectedTable).toBe('users')
    expect(store.pendingChangeCount).toBe(0)
  })

  it('drops the row selection of the previous table', () => {
    const store = storeShowingPosts()
    store.selectRow('{"id":5}', { metaKey: false, ctrlKey: false, shiftKey: false })

    store.navigateToRecord('users', 9, 'id')

    expect(store.selectedRowKeys).toEqual([])
  })

  it('shows the first page of the target table', () => {
    const store = storeShowingPosts()
    store.currentPage = 7

    store.navigateToRecord('users', 9, 'id')

    expect(store.currentPage).toBe(1)
  })
})

describe('databaseStore.commitChanges notices', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = api as unknown as typeof window.electronAPI
    api.databaseGetColumns.mockResolvedValue([idColumn])
    api.databaseGetForeignKeys.mockResolvedValue([])
    api.databaseGetData.mockResolvedValue({
      columns: ['id'],
      rows: [],
      total: 0,
      page: 1,
      perPage: 25,
      executionTime: 1,
      sql: ''
    })
  })

  function storeWithOneEdit() {
    const store = useDatabaseStore()
    store.setProjectPath('/sites/shop')
    store.selectedTable = 'users'
    store.columns = [idColumn]
    store.pendingUpdates.set('1', {
      type: 'update',
      primaryKey: { id: 1 },
      edits: { name: { column: 'name', originalValue: 'a', newValue: 'x', isNull: false } }
    })
    return store
  }

  it('tells the user when a commit fails and offers a retry', async () => {
    const store = storeWithOneEdit()
    const notices = useNoticeStore()
    api.databaseCommitChanges = vi
      .fn()
      .mockResolvedValue({ success: false, errors: ['Duplicate entry'] })
    await store.commitChanges()
    const n = notices.notices[0]
    expect(n.kind).toBe('error')
    expect(n.scope).toBe('database')
    expect(n.message).toContain('Duplicate entry')
    expect(n.action?.label).toBe('Retry')
  })

  it('confirms a commit', async () => {
    const store = storeWithOneEdit()
    const notices = useNoticeStore()
    api.databaseCommitChanges = vi.fn().mockResolvedValue({ success: true, errors: [] })
    await store.commitChanges()
    expect(notices.notices[0]).toMatchObject({
      kind: 'success',
      scope: 'database',
      message: '1 change committed'
    })
  })
})
