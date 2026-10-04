import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ContextMenu from './ContextMenu.vue'

describe('ContextMenu', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  })

  it('closes on Escape through the registry without making #app inert', async () => {
    const w = mount(ContextMenu, {
      props: { show: true, x: 10, y: 10, items: [{ label: 'Rename', action: () => {} }] }
    })
    await nextTick()
    expect(document.getElementById('app')!.hasAttribute('inert')).toBe(false)
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })
})
