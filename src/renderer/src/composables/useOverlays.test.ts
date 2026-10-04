import { describe, it, expect, beforeEach, vi } from 'vitest'
import { nextTick } from 'vue'
import { useOverlays, focusInto, type OverlayEntry } from './useOverlays'

function entry(id: string, over: Partial<OverlayEntry> = {}): OverlayEntry {
  const el = document.createElement('div')
  el.innerHTML = '<button id="first">a</button><button id="second">b</button>'
  document.getElementById('overlays')!.appendChild(el)
  return { id, kind: 'modal', closable: true, close: vi.fn(), el: () => el, ...over }
}

function press(key: string, prevented = false): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  if (prevented) e.preventDefault()
  window.dispatchEvent(e)
  return e
}

describe('useOverlays', () => {
  beforeEach(() => {
    // the registry is module-level: every test unregisters what it added
    document.body.innerHTML =
      '<div id="app"><button id="opener">open</button></div><div id="overlays"></div>'
  })

  it('stacks entries and reports their index', () => {
    const o = useOverlays()
    const a = entry('a')
    const b = entry('b')
    const offA = o.register(a)
    const offB = o.register(b)
    expect(o.indexOf('a')).toBe(0)
    expect(o.indexOf('b')).toBe(1)
    expect(o.top.value?.id).toBe('b')
    offB()
    offA()
    expect(o.stack.value).toHaveLength(0)
  })

  it('closes only the top entry on Escape', () => {
    const o = useOverlays()
    const a = entry('a')
    const b = entry('b')
    const offA = o.register(a)
    const offB = o.register(b)
    press('Escape')
    expect(b.close).toHaveBeenCalledTimes(1)
    expect(a.close).not.toHaveBeenCalled()
    offB()
    offA()
  })

  it('does nothing when the event was already handled', () => {
    const o = useOverlays()
    const a = entry('a')
    const off = o.register(a)
    press('Escape', true)
    expect(a.close).not.toHaveBeenCalled()
    off()
  })

  it('lets the top entry intercept Escape, and closes when it declines', () => {
    const o = useOverlays()
    let inFocusMode = true
    const a = entry('a', { interceptEscape: () => inFocusMode })
    const off = o.register(a)
    const first = press('Escape')
    expect(a.close).not.toHaveBeenCalled()
    expect(first.defaultPrevented).toBe(true)
    inFocusMode = false
    press('Escape')
    expect(a.close).toHaveBeenCalledTimes(1)
    off()
  })

  it('ignores Escape for a non-closable entry', () => {
    const o = useOverlays()
    const a = entry('a', { closable: false })
    const off = o.register(a)
    press('Escape')
    expect(a.close).not.toHaveBeenCalled()
    off()
  })

  it('sets inert on #app for modals, not for menus', () => {
    const o = useOverlays()
    const app = document.getElementById('app')!
    const offMenu = o.register(entry('m', { kind: 'menu' }))
    expect(app.hasAttribute('inert')).toBe(false)
    const offModal = o.register(entry('a'))
    expect(app.hasAttribute('inert')).toBe(true)
    offModal()
    expect(app.hasAttribute('inert')).toBe(false)
    offMenu()
  })

  it('moves focus into the overlay and back to the opener', async () => {
    const o = useOverlays()
    const opener = document.getElementById('opener') as HTMLButtonElement
    opener.focus()
    const a = entry('a')
    const off = o.register(a)
    await nextTick()
    expect(document.activeElement?.id).toBe('first')
    off()
    expect(document.activeElement).toBe(opener)
  })

  it('falls back when the opener left the document', async () => {
    const o = useOverlays()
    const opener = document.getElementById('opener') as HTMLButtonElement
    opener.focus()
    const editor = document.createElement('div')
    editor.id = 'editor-container'
    editor.tabIndex = -1
    document.getElementById('app')!.appendChild(editor)
    const off = o.register(entry('a'))
    await nextTick()
    opener.remove()
    off()
    expect(document.activeElement).toBe(editor)
  })
})

describe('focusInto', () => {
  it('prefers the selector, then autofocus, then the first focusable, then the element', () => {
    const el = document.createElement('div')
    el.innerHTML =
      '<button id="b1">x</button><input id="i1" autofocus /><button id="b2" class="go">y</button>'
    document.body.appendChild(el)
    focusInto(el, '.go')
    expect(document.activeElement?.id).toBe('b2')
    focusInto(el)
    expect(document.activeElement?.id).toBe('i1')
    el.innerHTML = '<p>nothing</p>'
    focusInto(el)
    expect(document.activeElement).toBe(el)
    expect(el.getAttribute('tabindex')).toBe('-1')
  })

  it('skips controls marked data-focus-skip, such as a close button', () => {
    const el = document.createElement('div')
    el.innerHTML = '<button data-focus-skip>×</button><input id="name" />'
    document.body.appendChild(el)
    focusInto(el)
    expect(document.activeElement?.id).toBe('name')
  })
})
