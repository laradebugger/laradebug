import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { ValueNode } from '@shared/types'
import type { ViewBlock } from '../../utils/resultView'
import LedgerRow from './LedgerRow.vue'
import { ledgerRowsView } from './ledgerView'

const int = (v: number): ValueNode => ({ t: 'int', v })
const str = (v: string): ValueNode => ({ t: 'string', v, len: v.length })
const model = (id: number, status: string | null): ValueNode => ({
  t: 'model',
  class: 'App\\Models\\Deployment',
  id,
  table: 'deployments',
  key: { name: 'id', value: id },
  exists: true,
  attributes: [
    { n: 'id', vis: 'public', v: int(id) },
    { n: 'status', vis: 'public', v: status === null ? { t: 'null' } : str(status) }
  ],
  casts: {},
  dirty: [],
  relations: []
})

const collection: ValueNode = {
  t: 'collection',
  class: 'Illuminate\\Database\\Eloquent\\Collection',
  id: 1,
  items: [
    { k: 0, v: model(7, 'finished') },
    { k: 1, v: model(6, null) }
  ],
  count: 2,
  model: 'App\\Models\\Deployment'
}

const block = (value: ValueNode): ViewBlock => ({
  key: 'b1',
  kind: 'expression',
  index: 1,
  label: 'Deployment::latest()->limit(2)->get()',
  line: 1,
  text: 'Collection (2) [ … ]',
  value
})

const chips = { queries: 1, queryMs: 2.7, requests: 0, requestMs: 0, warnings: 0 }

function mountRow(value: ValueNode, open = true) {
  return mount(LedgerRow, {
    props: {
      block: block(value),
      chips,
      open,
      format: 'php',
      html: '<span>dump body</span>',
      preview: 'preview',
      hit: false,
      attachment: null
    }
  })
}

describe('LedgerRow with a list of rows', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    ledgerRowsView.value = 'table'
  })

  it('opens a collection of models as a table with its size', () => {
    const w = mountRow(collection)
    expect(w.find('[data-test="ledger-table"]').exists()).toBe(true)
    expect(w.find('[data-test="body"]').exists()).toBe(false)
    expect(w.find('[data-test="rows-meta"]').text()).toBe('2 rows · 2 columns')
    const headers = w.findAll('th').map((th) => th.text())
    expect(headers).toEqual(['#', 'id', 'status'])
    const cells = w
      .findAll('tbody tr')[1]
      .findAll('td')
      .map((td) => td.text())
    expect(cells).toEqual(['2', '6', 'null'])
    expect(w.find('[data-test="row-format"]').exists()).toBe(false)
  })

  it('switches to the dump and back, and the choice holds for the next row', async () => {
    const w = mountRow(collection)
    await w.find('[data-test="view-dump"]').trigger('click')
    expect(w.find('[data-test="ledger-table"]').exists()).toBe(false)
    expect(w.find('[data-test="body"]').html()).toContain('dump body')
    expect(w.find('[data-test="row-format"]').exists()).toBe(true)
    expect(w.find('[data-test="view-dump"]').attributes('aria-pressed')).toBe('true')

    const next = mountRow(collection)
    expect(next.find('[data-test="body"]').exists()).toBe(true)

    await w.find('[data-test="view-table"]').trigger('click')
    expect(w.find('[data-test="ledger-table"]').exists()).toBe(true)
  })

  it('copies the rows as CSV and as JSON', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const w = mountRow(collection)

    await w.find('[data-test="copy-csv"]').trigger('click')
    await Promise.resolve()
    expect(writeText).toHaveBeenLastCalledWith('id,status\n7,finished\n6,')
    expect(w.find('[data-test="copy-csv"]').text()).toBe('Copied')

    await w.find('[data-test="copy-json"]').trigger('click')
    expect(JSON.parse(writeText.mock.lastCall![0])).toEqual([
      { id: 7, status: 'finished' },
      { id: 6, status: null }
    ])
  })

  it('opens the detail view from Open', async () => {
    const w = mountRow(collection)
    await w.find('[data-test="open-detail"]').trigger('click')
    expect(w.emitted('openDetail')).toHaveLength(1)
  })

  it('leaves values that are not rows as they were', () => {
    const w = mountRow({ ...collection, items: [{ k: 0, v: int(1) }] } as ValueNode)
    expect(w.find('[data-test="rows-bar"]').exists()).toBe(false)
    expect(w.find('[data-test="ledger-table"]').exists()).toBe(false)
    expect(w.find('[data-test="body"]').exists()).toBe(true)
  })

  it('shows nothing of the table while the row is closed', () => {
    const w = mountRow(collection, false)
    expect(w.find('[data-test="rows-bar"]').exists()).toBe(false)
    expect(w.find('[data-test="ledger-table"]').exists()).toBe(false)
  })
})
