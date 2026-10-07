import { describe, it, expect } from 'vitest'
import { memberItems } from './memberItems'
import { oracle, EB, EC, HAS_MANY, CARBON } from './testProject'
import type { PhpType } from './typeResolver'

const labels = async (type: PhpType, partial = '') =>
  (await memberItems(type, partial, oracle))
    .sort((a, b) => a.sort.localeCompare(b.sort))
    .map((i) => i.label)

const INVOICE: PhpType = { kind: 'model', name: 'App\\Models\\Invoice' }

describe('memberItems', () => {
  it('a model: attributes, then accessors and relations, relation queries, its own methods, the everyday calls', async () => {
    const got = await labels(INVOICE)
    expect(got.slice(0, 5)).toEqual(['created_at', 'meta', 'paid_at', 'sent_at', 'status'])
    expect(got).toEqual(
      expect.arrayContaining([
        'customer',
        'lines',
        'total_label',
        'lines()',
        'label',
        'save',
        'fresh'
      ])
    )
    expect(got.indexOf('label')).toBeLessThan(got.indexOf('save'))
  })

  it("a builder of a model: the model's scopes first, then the everyday builder calls; the rest after two letters, plumbing never", async () => {
    const b: PhpType = { kind: 'builder', model: 'App\\Models\\Invoice', cls: EB }
    const got = await labels(b)
    expect(got.slice(0, 2)).toEqual(['active', 'published'])
    expect(got).toEqual(expect.arrayContaining(['where', 'with', 'latest', 'get', 'first']))
    expect(got).not.toContain('lockForUpdate')
    expect(await labels(b, 'lo')).toContain('lockForUpdate')
    expect(await labels(b, 'ad')).not.toContain('addNestedWhereQuery')
  })

  it('a relation builder offers its own methods too', async () => {
    const got = await labels({ kind: 'builder', model: 'App\\Models\\Deployment', cls: HAS_MANY })
    expect(got).toEqual(expect.arrayContaining(['create', 'where']))
  })

  it('a collection: its everyday methods, the rest after two letters, never statics, magic or ArrayAccess plumbing', async () => {
    const c: PhpType = { kind: 'collection', cls: EC, item: INVOICE }
    const got = await labels(c)
    expect(got).toEqual(expect.arrayContaining(['first', 'map', 'filter', 'load']))
    for (const hidden of ['offsetGet', 'getIterator', 'macro', 'make', 'chunkWhile'])
      expect(got, hidden).not.toContain(hidden)
    expect(await labels(c, 'ch')).toContain('chunkWhile')
  })

  it('a plain class: its properties, then its instance methods; no statics, no magic', async () => {
    const got = await labels({ kind: 'class', name: CARBON })
    expect(got[0]).toBe('year')
    expect(got).toEqual(expect.arrayContaining(['addDays', 'format', 'copy']))
    expect(got).not.toContain('now')
    expect(got).not.toContain('__get')
  })

  it('a class before :: — an enum: its cases first, its static methods, its constants, and class', async () => {
    const items = await memberItems(
      { kind: 'static', name: 'App\\Enums\\InvoiceStatus' },
      '',
      oracle
    )
    const sorted = items.sort((a, b) => a.sort.localeCompare(b.sort))
    expect(sorted[0]).toMatchObject({ label: 'Draft', kind: 'case' })
    expect(sorted.map((i) => i.label)).toEqual(expect.arrayContaining(['from', 'DEFAULT', 'class']))
    expect(sorted.find((i) => i.label === 'label')).toBeUndefined() // an instance method
  })

  it('a model before ::: scopes, then the everyday calls forwarded to the builder', async () => {
    const got = await labels({ kind: 'static', name: 'App\\Models\\Invoice' })
    expect(got[0]).toBe('active')
    expect(got).toEqual(expect.arrayContaining(['all', 'query', 'where', 'first', 'class']))
    expect(got).not.toContain('lockForUpdate')
  })

  it('a facade before ::: its own static methods, then the methods of what it resolves to', async () => {
    expect(await labels({ kind: 'static', name: 'Illuminate\\Support\\Facades\\Http' })).toContain(
      'withToken'
    )
    expect(await labels({ kind: 'static', name: 'App\\Facades\\Payments' })).toEqual(
      expect.arrayContaining(['charge', 'client'])
    )
  })

  it('the query builder (DB::table): its everyday methods, never its internal public properties', async () => {
    const got = await labels({
      kind: 'builder',
      model: null,
      cls: 'Illuminate\\Database\\Query\\Builder'
    })
    expect(got).toEqual(expect.arrayContaining(['where', 'get']))
    expect(got).not.toContain('wheres')
  })

  it('a factory: its methods (state methods, create, make), not statics', async () => {
    const got = await labels({
      kind: 'factory',
      model: 'App\\Models\\User',
      cls: 'Database\\Factories\\UserFactory',
      many: false
    })
    expect(got).toEqual(expect.arrayContaining(['unverified', 'create', 'definition']))
  })
})
