import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import BaseModal from './BaseModal.vue'
import { useOverlays } from '../../composables/useOverlays'

function dialog(): HTMLElement | null {
  return document.querySelector('#overlays [role="dialog"]')
}

function press(key: string, init: KeyboardEventInit = {}): void {
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  )
}

describe('BaseModal', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  })

  it('renders a labelled dialog with header, body and footer', async () => {
    const w = mount(BaseModal, {
      props: { open: true, title: 'Preferences', size: 'sm' },
      slots: {
        default: '<p data-test="body">hello</p>',
        header: '<span data-test="extra">tabs</span>',
        footer: '<button data-test="ok">OK</button>'
      }
    })
    await nextTick()
    const d = dialog()!
    expect(d.getAttribute('aria-modal')).toBe('true')
    const labelId = d.getAttribute('aria-labelledby')!
    expect(document.getElementById(labelId)?.textContent).toContain('Preferences')
    expect(d.querySelector('[data-test="extra"]')).not.toBeNull()
    expect(d.querySelector('[data-test="body"]')).not.toBeNull()
    expect(d.querySelector('[data-test="ok"]')).not.toBeNull()
    expect(d.style.width).toBe('420px')
    w.unmount()
  })

  it('emits close from the × button, the backdrop and Escape', async () => {
    const w = mount(BaseModal, { props: { open: true, title: 'T' } })
    await nextTick()
    ;(document.querySelector('#overlays [aria-label="Close"]') as HTMLElement).click()
    ;(document.querySelector('#overlays [data-test="backdrop"]') as HTMLElement).click()
    press('Escape')
    expect(w.emitted('close')).toHaveLength(3)
    w.unmount()
  })

  it('ignores all three when not closable and hides the × button', async () => {
    const w = mount(BaseModal, { props: { open: true, title: 'T', closable: false } })
    await nextTick()
    expect(document.querySelector('#overlays [aria-label="Close"]')).toBeNull()
    ;(document.querySelector('#overlays [data-test="backdrop"]') as HTMLElement).click()
    press('Escape')
    expect(w.emitted('close')).toBeUndefined()
    w.unmount()
  })

  it('passes interceptEscape to the registry and re-emits keydown from the dialog', async () => {
    let handled = true
    const w = mount(BaseModal, {
      props: { open: true, title: 'T', interceptEscape: () => handled }
    })
    await nextTick()
    press('Escape')
    expect(w.emitted('close')).toBeUndefined()
    handled = false
    press('Escape')
    expect(w.emitted('close')).toHaveLength(1)
    dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(w.emitted('keydown')).toHaveLength(1)
    w.unmount()
  })

  it('emits confirm on ⌘↵ inside the dialog', async () => {
    const w = mount(BaseModal, { props: { open: true, title: 'T' } })
    await nextTick()
    dialog()!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true })
    )
    expect(w.emitted('confirm')).toHaveLength(1)
    w.unmount()
  })

  it('focuses the first body control, not the × button', async () => {
    const w = mount(BaseModal, {
      props: { open: true, title: 'T' },
      slots: { default: '<input id="name" />' }
    })
    await nextTick()
    await nextTick()
    expect(document.activeElement?.id).toBe('name')
    w.unmount()
  })

  it('focuses initialFocus and unregisters when closed', async () => {
    const w = mount(BaseModal, {
      props: { open: true, title: 'T', initialFocus: '#go' },
      slots: { default: '<button>no</button><button id="go">yes</button>' }
    })
    await nextTick()
    await nextTick()
    expect(document.activeElement?.id).toBe('go')
    expect(useOverlays().stack.value).toHaveLength(1)
    await w.setProps({ open: false })
    expect(useOverlays().stack.value).toHaveLength(0)
    expect(dialog()).toBeNull()
    w.unmount()
  })

  it('stacks: the second dialog sits higher and only its backdrop is light', async () => {
    const a = mount(BaseModal, { props: { open: true, title: 'A' } })
    const b = mount(BaseModal, { props: { open: true, title: 'B' } })
    await nextTick()
    const dialogs = document.querySelectorAll<HTMLElement>('#overlays [data-test="overlay"]')
    expect(dialogs[0].style.zIndex).toBe('100')
    expect(dialogs[1].style.zIndex).toBe('110')
    const backdrops = document.querySelectorAll<HTMLElement>('#overlays [data-test="backdrop"]')
    expect(backdrops[0].style.opacity).toBe('0.6')
    expect(backdrops[1].style.opacity).toBe('0.2')
    b.unmount()
    a.unmount()
  })

  it('sits under its anchor element, inside the window, with no dim', async () => {
    const anchor = document.createElement('button')
    document.body.appendChild(anchor)
    anchor.getBoundingClientRect = () =>
      ({
        left: 20,
        top: 10,
        bottom: 36,
        right: 120,
        width: 100,
        height: 26,
        x: 20,
        y: 10
      }) as DOMRect
    const w = mount(BaseModal, {
      props: { open: true, title: 'Menu', size: 'xs', anchorEl: anchor },
      slots: { default: '<p>body</p>' }
    })
    await nextTick()
    const d = dialog()!
    expect(d.style.width).toBe('280px')
    expect(d.style.left).toBe('20px')
    expect(d.style.top).toBe('42px')
    const backdrop = document.querySelector('[data-test="backdrop"]') as HTMLElement
    expect(backdrop.style.opacity).toBe('0')
    w.unmount()
    anchor.remove()
  })
})
