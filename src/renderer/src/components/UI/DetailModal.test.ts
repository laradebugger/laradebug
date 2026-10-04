import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import DetailModal from './DetailModal.vue'
import { useModalStack } from '../../composables/useModalStack'

describe('DetailModal', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    useModalStack().closeAll()
  })

  it('renders as a large dialog titled after the entry and pops itself on Escape', async () => {
    const { pushDetailModal, modalStack } = useModalStack()
    const id = pushDetailModal(
      'sql',
      { query: 'select 1', time: 1.2, bindings: [] },
      'SQL Query #1',
      0
    )
    const w = mount(DetailModal, { props: { modal: modalStack.value[0] } })
    await nextTick()
    const dialog = document.querySelector<HTMLElement>('#overlays [role="dialog"]')!
    expect(dialog.style.width).toBe('900px')
    expect(dialog.textContent).toContain('SQL Query #1')
    // the body is formatted off the main tick (rAF + setTimeout)
    await new Promise((r) => setTimeout(r, 30))
    await nextTick()
    expect(dialog.textContent).toContain('select 1')
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    expect(modalStack.value.find((m) => m.id === id)).toBeUndefined()
    w.unmount()
  })
})
