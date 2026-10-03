import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useDatabaseStore } from './databaseStore'
import type { ColumnInfo } from '@shared/types'

const api = {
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
