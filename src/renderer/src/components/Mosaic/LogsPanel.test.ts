import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import LogsPanel from './LogsPanel.vue'
import { usePailStore } from '../../stores/pailStore'
import { useAIStore } from '../../stores/aiStore'
import { useModalStack } from '../../composables/useModalStack'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useProjectStore } from '../../stores/projectStore'

describe('LogsPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = { saveLayout: async () => {}, getLayout: async () => null } as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('says whether pail runs when empty, and is off with a switch when disabled', async () => {
    const store = usePailStore()
    expect(mount(LogsPanel).text()).toContain('pail is not running')
    store.setRunning(true)
    expect(mount(LogsPanel).text()).toContain('pail')
    store.setEnabled(false)
    const w = mount(LogsPanel)
    expect(w.text()).toContain('not captured this run')
    await w.get('[data-test="capture-switch"]').trigger('change')
    expect(w.emitted('toggleCapture')).toHaveLength(1)
  })

  it('shows the last log in its strip line', () => {
    const store = usePailStore()
    store.addLog({
      id: '1',
      timestamp: '14:02:11',
      level: 'warning',
      message: 'Undefined array key "missing"',
      raw: ''
    })
    const w = mount(LogsPanel)
    expect(w.get('[data-test="panel-header"]').text()).toContain('1')
    useMosaicStore().setCollapsed('p1', 'logs', true)
    expect(mount(LogsPanel).text()).toContain('WARNING Undefined array key "missing"')
  })

  it('shows a row as the level, the message with its context, and the time underneath', () => {
    const store = usePailStore()
    store.addLog({
      id: '1',
      timestamp: '2026-10-04T18:56:10.000Z',
      level: 'info',
      message: 'checked',
      context: { id: '1', user: "array ( 'name' => 'Sally', )" },
      raw: ''
    })
    const row = mount(LogsPanel).get('[data-test="log-row"]')
    expect(row.text()).toContain('info') // uppercased by CSS
    expect(row.text()).toContain('checked')
    expect(row.get('[data-test="log-context"]').text()).toBe(
      "id: 1 · user: array ( 'name' => 'Sally', )"
    )
  })
  it('a log forwarded by ray() or ds() says so; one tailed by Pail does not', () => {
    const store = usePailStore()
    const base = { timestamp: '2026-10-04T18:56:10.000Z', level: 'info' as const, raw: '' }
    store.addLog({ ...base, id: '1', message: 'from pail' })
    store.addLog({ ...base, id: '2', message: 'from ray', reporter: 'ray' })
    store.addLog({ ...base, id: '3', message: 'from ds', reporter: 'laradumps' })
    const rows = mount(LogsPanel).findAll('[data-test="log-row"]')
    expect(
      rows.map((r) =>
        r.find('[data-test="log-source"]').exists() ? r.get('[data-test="log-source"]').text() : ''
      )
    ).toEqual(['', 'ray', 'ds'])
  })

  it('gives a row an Ask that attaches the log entry, without opening the row', async () => {
    const store = usePailStore()
    store.addLog({ id: '7', timestamp: '14:02:11', level: 'error', message: 'boom' } as never)
    const w = mount(LogsPanel)
    const pushed = useModalStack().modalStack.value.length
    await w.get('[data-test="log-row"] [data-test="ask"]').trigger('click')
    expect(useAIStore().sticky[0].attachment).toMatchObject({ kind: 'log', entry: { id: '7' } })
    expect(useModalStack().modalStack.value).toHaveLength(pushed)
  })

  it('the level filter chips say which levels are shown, in their level colour', async () => {
    const store = usePailStore()
    const base = { timestamp: '2026-10-04T18:56:10.000Z', raw: '' }
    store.addLog({ ...base, id: '1', level: 'info', message: 'a' })
    store.addLog({ ...base, id: '2', level: 'error', message: 'b' })
    const w = mount(LogsPanel)
    const levelChips = () =>
      w.findAll('button[aria-pressed]').filter((b) => /^(info|error)\s*\d/i.test(b.text().trim()))
    const chips = levelChips()
    expect(chips.length).toBeGreaterThanOrEqual(2)
    for (const c of chips) expect(c.classes().join(' ')).not.toMatch(/soft[a-z]/)
    expect(chips.every((c) => c.attributes('aria-pressed') === 'true')).toBe(true)
    await chips[0].trigger('click')
    const after = levelChips()
    expect(after.map((c) => c.attributes('aria-pressed'))).toContain('false')
    expect(after.find((c) => c.attributes('aria-pressed') === 'false')!.classes()).toContain(
      'opacity-50'
    )
  })
})
