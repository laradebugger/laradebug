import { describe, it, expect, beforeEach, vi } from 'vitest'

const chipsSpy = vi.hoisted(() => ({ calls: 0 }))
vi.mock('../../utils/ledger', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../../utils/ledger')>()
  return {
    ...mod,
    chipsFor: (...args: Parameters<typeof mod.chipsFor>) => {
      chipsSpy.calls++
      return mod.chipsFor(...args)
    }
  }
})
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { ExecutionResult } from '@shared/types'
import Ledger from './Ledger.vue'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useAIStore } from '../../stores/aiStore'
import { useModalStack } from '../../composables/useModalStack'

const result: ExecutionResult = {
  status: 'ok',
  resultMode: 'all',
  exception: null,
  parseError: null,
  notices: [],
  stderr: '',
  runId: 'run_test',
  source: { kind: 'user' },
  exitCode: 0,
  executionTime: 112,
  output: '',
  httpRequests: [],
  blocks: [
    {
      kind: 'expression',
      index: 1,
      label: '$serverId = 1',
      line: 1,
      text: '1',
      value: { t: 'int', v: 1 }
    },
    {
      kind: 'expression',
      index: 2,
      label: 'User::all()',
      line: 2,
      text: 'Collection {#1\n  items: []\n}',
      value: {
        t: 'collection',
        class: 'Illuminate\\Database\\Eloquent\\Collection',
        id: 1,
        items: [{ k: 0, v: { t: 'int', v: 1 } }],
        count: 3,
        model: null
      }
    },
    {
      kind: 'warning',
      level: 'Warning',
      message: 'Undefined array key "missing"',
      line: 3,
      file: null,
      origin: { line: 3, block: null }
    }
  ],
  sqlQueries: [
    { query: 'select * from users', bindings: [], time: 5.46, origin: { line: 2, block: 2 } }
  ]
}

type Exposed = { toggleAll: () => void; allCollapsed: boolean }

describe('Ledger', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useModalStack().closeAll()
  })

  it('starts every row closed: the label with a preview under it, no body', () => {
    const w = mount(Ledger, { props: { result, format: 'php' } })
    const row1 = w.get('[data-test="row-1"]')
    expect(row1.text()).toContain('$serverId = 1')
    expect(row1.get('[data-test="preview"]').text()).toBe('1')
    expect(row1.find('[data-test="body"]').exists()).toBe(false)
    const row2 = w.get('[data-test="row-2"]')
    expect(row2.get('[data-test="preview"]').text()).toContain('Collection (3) [')
    expect(row2.get('[data-test="preview"]').text()).toContain('… 2 more')
    expect(row2.find('[data-test="body"]').exists()).toBe(false)
    expect(row2.find('[data-test="chip-queries"]').exists()).toBe(false)
  })

  it('opens a row to its chips and full dump, and closes it again', async () => {
    const w = mount(Ledger, { props: { result, format: 'php' } })
    const row2 = w.get('[data-test="row-2"]')
    await row2.get('[data-test="toggle"]').trigger('click')
    expect(row2.find('[data-test="preview"]').exists()).toBe(false)
    expect(row2.get('[data-test="body"]').text()).toContain('Collection {#1')
    expect(row2.get('[data-test="chip-queries"]').text()).toBe('1 query · 5.46 ms')
    expect(row2.get('[data-test="chip-type"]').text()).toContain('Collection (3)')
    expect(row2.find('[data-test="chip-requests"]').exists()).toBe(false)
    await row2.get('[data-test="toggle"]').trigger('click')
    expect(row2.find('[data-test="body"]').exists()).toBe(false)
  })

  it('toggles a row and toggles all', async () => {
    const w = mount(Ledger, { props: { result, format: 'php' } })
    await w.get('[data-test="row-1"] [data-test="toggle"]').trigger('click')
    expect(w.get('[data-test="row-1"]').find('[data-test="body"]').exists()).toBe(true)
    ;(w.vm as unknown as Exposed).toggleAll()
    await w.vm.$nextTick()
    expect(w.findAll('[data-test="body"]')).toHaveLength(0)
    expect((w.vm as unknown as Exposed).allCollapsed).toBe(true)
    ;(w.vm as unknown as Exposed).toggleAll()
    await w.vm.$nextTick()
    expect(w.findAll('[data-test="body"]')).toHaveLength(2)
  })

  it('shows a warning row that follows its line', async () => {
    const w = mount(Ledger, { props: { result, format: 'php' } })
    const warning = w.get('[data-test="warning-row"]')
    expect(warning.text()).toContain('Warning')
    expect(warning.text()).toContain('line 3')
    expect(warning.text()).toContain('Undefined array key "missing"')
    await warning.trigger('click')
    expect(useMosaicStore().trace?.target).toEqual({ kind: 'line', line: 3 })
  })

  it('follows the queries chip and opens the detail modal from the type chip', async () => {
    const w = mount(Ledger, { props: { result, format: 'php' } })
    await w.get('[data-test="row-2"] [data-test="toggle"]').trigger('click')
    await w.get('[data-test="chip-queries"]').trigger('click')
    expect(useMosaicStore().trace?.target).toEqual({ kind: 'queries', line: 2, block: 2 })
    await w.get('[data-test="chip-type"]').trigger('click')
    expect(useModalStack().stackLength.value).toBe(1)
  })

  it('opens and marks the row a trace points at', async () => {
    const w = mount(Ledger, { props: { result, format: 'php' } })
    useMosaicStore().follow({ kind: 'block', index: 2 })
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    const row2 = w.get('[data-test="row-2"]')
    expect(row2.find('[data-test="body"]').exists()).toBe(true)
    expect(row2.classes()).toContain('ledger-hit')
  })

  it('renders JSON when the format says so, with a row override back to PHP', async () => {
    const w = mount(Ledger, { props: { result, format: 'json' } })
    const row2 = w.get('[data-test="row-2"]')
    await row2.get('[data-test="toggle"]').trigger('click')
    expect(row2.get('[data-test="body"]').text()).toContain('[')
    await row2.get('[data-test="row-format"]').trigger('click')
    expect(row2.get('[data-test="body"]').text()).toContain('Collection {#1')
  })

  it('honours a trace issued just before it mounted (the panel was collapsed)', async () => {
    useMosaicStore().follow({ kind: 'block', index: 2 })
    const w = mount(Ledger, { props: { result, format: 'php' } })
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    const row2 = w.get('[data-test="row-2"]')
    expect(row2.classes()).toContain('ledger-hit')
    expect(row2.find('[data-test="body"]').exists()).toBe(true)
  })

  it('lights the row of a hovered line — the editor hovers by line', async () => {
    const w = mount(Ledger, { props: { result, format: 'php' } })
    await w.vm.$nextTick()
    useMosaicStore().setHover({ line: 1, block: null })
    await w.vm.$nextTick()
    expect(w.get('[data-test="row-1"]').classes()).toContain('ledger-hit')
    expect(w.get('[data-test="row-2"]').classes()).not.toContain('ledger-hit')
  })

  it('computes chips once per result, not again on every hover', async () => {
    chipsSpy.calls = 0
    const w = mount(Ledger, { props: { result, format: 'php' } })
    await w.vm.$nextTick()
    const afterMount = chipsSpy.calls
    expect(afterMount).toBeLessThanOrEqual(2) // one per numbered row
    useMosaicStore().setHover({ line: 1, block: 1 })
    await w.vm.$nextTick()
    useMosaicStore().setHover(null)
    await w.vm.$nextTick()
    expect(chipsSpy.calls).toBe(afterMount)
  })

  it('does not replay a trace it already handled when it remounts', async () => {
    useMosaicStore().follow({ kind: 'block', index: 2 })
    const first = mount(Ledger, { props: { result, format: 'php' } })
    await first.vm.$nextTick()
    expect(first.get('[data-test="row-2"]').classes()).toContain('ledger-hit')
    first.unmount()
    const again = mount(Ledger, { props: { result, format: 'php' } })
    await again.vm.$nextTick()
    await again.vm.$nextTick()
    expect(again.get('[data-test="row-2"]').classes()).not.toContain('ledger-hit')
  })
  it('gives every result row and warning row an Ask that attaches it', async () => {
    const ai = useAIStore()
    const w = mount(Ledger, { props: { result, format: 'php' } })
    await w.get('[data-test="row-2"] [data-test="ask"]').trigger('click')
    expect(ai.focused[0].attachment).toMatchObject({ kind: 'result', index: 2, runId: 'run_test' })
    await w.get('[data-test="warning-row"] [data-test="ask"]').trigger('click')
    expect(ai.focused[1].attachment).toMatchObject({
      kind: 'warning',
      block: { kind: 'warning', message: 'Undefined array key "missing"' }
    })
    expect(ai.showPanel).toBe(true)
    // the row itself did not toggle open
    expect(w.get('[data-test="row-2"] [data-test="toggle"]').attributes('aria-expanded')).toBe(
      'false'
    )
  })
})
