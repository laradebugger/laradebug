import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as dumpValueModule from '../../utils/dumpValue'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
vi.mock('../../utils/dumpValue', async (load) => {
  const real = await load<typeof import('../../utils/dumpValue')>()
  return { ...real, dumpPreview: vi.fn(real.dumpPreview) }
})
import DumpsPanel from './DumpsPanel.vue'
import MosaicPanel from './MosaicPanel.vue'
import { useDebuggerStore } from '../../stores/debuggerStore'
import { useAIStore } from '../../stores/aiStore'
import { useProjectStore } from '../../stores/projectStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useModalStack } from '../../composables/useModalStack'

describe('DumpsPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = { saveLayout: async () => {}, getLayout: async () => null } as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('names the bound ports when listening and empty, and is off otherwise', async () => {
    const store = useDebuggerStore()
    const off = mount(DumpsPanel)
    expect(off.text()).toContain('not captured this run')
    await off.get('[data-test="capture-switch"]').trigger('change')
    expect(off.emitted('toggleCapture')).toHaveLength(1)
    store.setListening(true)
    store.setPorts([23517, 9191])
    expect(mount(DumpsPanel).text()).toContain('listening on 23517 · 9191')
  })
  it('gives a dump an Ask that attaches it, without opening the detail', async () => {
    const store = useDebuggerStore()
    store.setListening(true)
    store.addEvent({ id: 'd1', timestamp: '14:02:11', type: 'log', content: { id: 1 } })
    const w = mount(DumpsPanel)
    await w.get('[data-test="dump-row"] [data-test="ask"]').trigger('click')
    expect(useAIStore().sticky[0].attachment).toMatchObject({ kind: 'dump', event: { id: 'd1' } })
  })

  describe('one line per dump (board B)', () => {
    const add = (e: Record<string, unknown>) =>
      useDebuggerStore().addEvent({
        id: String(Math.random()),
        timestamp: '2026-10-08T18:52:47.000Z',
        type: 'log',
        content: 'x',
        ...e
      } as never)
    const setup = () => {
      useDebuggerStore().setListening(true)
      useModalStack().closeAll()
      return mount(DumpsPanel)
    }

    it('a row: rail, time, line chip, label, the value on one line, the source', async () => {
      const w = setup()
      add({
        id: 'a',
        content: "[\n    'site' => 'shop',\n]",
        line: 2,
        source: 'ray',
        label: 'sites'
      })
      await w.vm.$nextTick()
      const row = w.get('[data-test="dump-row"]')
      // a row that takes focus shows the same ring as a button
      expect(row.classes()).toContain('focus-ring')
      expect(row.get('[data-test="dump-time"]').text()).toMatch(/^\d\d:\d\d:\d\d$/)
      expect(row.get('[data-test="trace-chip"]').text()).toBe('line 2')
      expect(row.get('[data-test="dump-label"]').text()).toBe('sites')
      expect(row.get('[data-test="dump-value"]').text()).toBe("['site' => 'shop']")
      expect(row.get('[data-test="dump-source"]').text()).toBe('ray')
      expect(row.get('[data-test="dump-rail"]').attributes('style')).toContain('var(--dump-color)')
    })

    it('a dump from elsewhere shows file:line; LaraDumps from Tinker shows no origin', async () => {
      const w = setup()
      add({
        id: 'b',
        origin: { file: '/app/app/Jobs/SyncSite.php', line_number: 42 },
        source: 'ray'
      })
      add({ id: 'c', source: 'laradumps' })
      await w.vm.$nextTick()
      const rows = w.findAll('[data-test="dump-row"]')
      expect(rows[0].get('[data-test="dump-where"]').text()).toBe('Jobs/SyncSite.php:42')
      expect(rows[1].find('[data-test="dump-where"]').exists()).toBe(false)
      expect(rows[1].find('[data-test="trace-chip"]').exists()).toBe(false)
      expect(rows[1].get('[data-test="dump-source"]').text()).toBe('ds')
    })

    it("a ray colour colours the rail; an exception's rail is the error colour", async () => {
      const w = setup()
      add({ id: 'd', color: 'green' })
      add({ id: 'e', type: 'exception', content: { class: 'RuntimeException', message: 'boom' } })
      await w.vm.$nextTick()
      const rails = w.findAll('[data-test="dump-rail"]').map((r) => r.attributes('style'))
      expect(rails[0]).toContain('var(--success-color)')
      expect(rails[1]).toContain('var(--error-color)')
    })

    it('a click opens the dump in the detail dialog; the line chip only follows the line', async () => {
      const w = setup()
      add({ id: 'f', line: 4 })
      await w.vm.$nextTick()
      await w.get('[data-test="trace-chip"]').trigger('click')
      expect(useModalStack().modalStack.value).toHaveLength(0)
      expect(useMosaicStore().trace?.target).toMatchObject({ kind: 'line', line: 4 })
      await w.get('[data-test="dump-row"]').trigger('click')
      expect(useModalStack().modalStack.value[0]).toMatchObject({
        panelType: 'debugger',
        data: { id: 'f' }
      })
    })

    it('hovering a row lights its line; the line hovered in the code lights the row', async () => {
      const w = setup()
      add({ id: 'g', line: 6 })
      await w.vm.$nextTick()
      await w.get('[data-test="dump-row"]').trigger('mouseenter')
      expect(useMosaicStore().hover).toEqual({ line: 6, block: null })
      await w.get('[data-test="dump-row"]').trigger('mouseleave')
      expect(useMosaicStore().hover).toBeNull()
      useMosaicStore().setHover({ line: 6, block: null })
      await w.vm.$nextTick()
      expect(w.get('[data-test="dump-row"]').attributes('data-lit')).toBe('true')
    })

    it('a dump is parsed once, however often the hover changes', async () => {
      const w = setup()
      add({ id: 'h', content: "[\n    'a' => 1,\n]", line: 2 })
      await w.vm.$nextTick()
      const preview = vi.mocked(dumpValueModule.dumpPreview)
      preview.mockClear()
      for (const line of [1, 2, 3, 2, 1]) {
        useMosaicStore().setHover({ line, block: null })
        await w.vm.$nextTick()
      }
      expect(preview).not.toHaveBeenCalled()
    })

    it('Enter on Ask or the line chip does not open the dialog; Enter and Space on the row do', async () => {
      const w = setup()
      add({ id: 'k', line: 2 })
      await w.vm.$nextTick()
      await w.get('[data-test="trace-chip"]').trigger('keydown', { key: 'Enter' })
      await w.get('[data-test="ask"]').trigger('keydown', { key: 'Enter' })
      expect(useModalStack().modalStack.value).toHaveLength(0)
      await w.get('[data-test="dump-row"]').trigger('keydown', { key: ' ' })
      expect(useModalStack().modalStack.value).toHaveLength(1)
    })

    it('dumps sharing one id (ray(42, true, null)) are three rows, each with its own key', async () => {
      const w = setup()
      add({ id: 'same', content: '42' })
      add({ id: 'same', content: { content: true, label: 'Boolean' }, type: 'custom' })
      add({ id: 'same', content: { content: null, label: 'Null' }, type: 'custom' })
      await w.vm.$nextTick()
      expect(w.findAll('[data-test="dump-row"]')).toHaveLength(3)
      const seqs = useDebuggerStore().events.map((e) => e.seq)
      expect(new Set(seqs).size).toBe(3)
    })

    it('ray()->pause() is a paused row with Continue and Stop; the answer goes to main', async () => {
      const released: unknown[] = []
      window.electronAPI = {
        ...window.electronAPI,
        debuggerReleaseLock: async (name: string, stop: boolean) => {
          released.push([name, stop])
        }
      } as never
      const w = setup()
      add({ id: 'p1', type: 'pause', content: 'abc', line: 4 })
      add({ id: 'p2', type: 'pause', content: 'def' })
      await w.vm.$nextTick()
      const rows = w.findAll('[data-test="dump-pause"]')
      expect(rows).toHaveLength(2)
      expect(rows[0].text()).toContain('paused')
      await rows[0].get('[data-test="pause-continue"]').trigger('click')
      await rows[1].get('[data-test="pause-stop"]').trigger('click')
      await w.vm.$nextTick()
      expect(released).toEqual([
        ['abc', false],
        ['def', true]
      ])
      const after = w.findAll('[data-test="dump-pause"]')
      expect(after[0].text()).toContain('continued')
      expect(after[1].text()).toContain('stopped')
      expect(after[0].find('[data-test="pause-continue"]').exists()).toBe(false)
      expect(useModalStack().modalStack.value).toHaveLength(0)
    })

    it('a check folded onto a dump shows as a badge that says whether it passed', async () => {
      const w = setup()
      add({ id: 'c1', content: 'hello world', check: { label: "contains 'world'", ok: true } })
      add({ id: 'c2', content: 'nope', check: { label: 'JSON', ok: false } })
      await w.vm.$nextTick()
      const badges = w.findAll('[data-test="dump-check"]')
      expect(badges.map((b) => [b.text(), b.attributes('data-ok')])).toEqual([
        ["contains 'world'", 'true'],
        ['JSON', 'false']
      ])
    })

    it('a separator or a new screen is a divider, with the screen name, that opens nothing', async () => {
      const w = setup()
      add({ content: 'before' })
      add({ type: 'separator', content: '' })
      add({ type: 'separator', content: 'screen two' })
      await w.vm.$nextTick()
      expect(w.findAll('[data-test="dump-row"]')).toHaveLength(1)
      expect(w.findComponent(MosaicPanel).props('count')).toBe(1)
      const dividers = w.findAll('[data-test="dump-divider"]')
      expect(dividers.map((d) => d.text())).toEqual(['', 'screen two'])
      await dividers[1].trigger('click')
      expect(useModalStack().modalStack.value).toHaveLength(0)
    })
  })
})
