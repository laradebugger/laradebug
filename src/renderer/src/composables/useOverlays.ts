import { ref, computed, nextTick, readonly, type Ref, type ComputedRef } from 'vue'

/**
 * One stack for everything that floats: modals, the palette, context menus.
 * Owns the single Escape listener, `inert` on #app while a modal is open,
 * and giving focus back to whatever had it when the overlay opened.
 */
export interface OverlayEntry {
  id: string
  kind: 'modal' | 'palette' | 'menu'
  closable: boolean
  close: () => void
  el: () => HTMLElement | null
  // Return true to consume Escape (leave a sub-mode, go back a view) instead of closing
  interceptEscape?: () => boolean
}

export const OVERLAY_Z_BASE = 100

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const stack = ref<OverlayEntry[]>([])
const openers = new Map<string, Element | null>()
let listening = false

function app(): HTMLElement | null {
  return document.getElementById('app')
}

function blocksApp(e: OverlayEntry): boolean {
  return e.kind !== 'menu'
}

function syncInert(): void {
  app()?.toggleAttribute('inert', stack.value.some(blocksApp))
}

function onKeydown(e: KeyboardEvent): void {
  // Something inside the overlay (Monaco, a cell editor) may already have used the key
  if (e.key !== 'Escape' || e.defaultPrevented) return
  const top = stack.value[stack.value.length - 1]
  if (!top) return
  if (top.interceptEscape?.()) {
    e.preventDefault()
    return
  }
  if (!top.closable) return
  e.preventDefault()
  top.close()
}

function ensureListener(): void {
  if (listening) return
  window.addEventListener('keydown', onKeydown)
  listening = true
}

function firstFocusable(el: HTMLElement): HTMLElement | null {
  // A dialog's × button is focusable but never where typing should start
  for (const candidate of el.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    if (!candidate.hasAttribute('data-focus-skip')) return candidate
  }
  return null
}

export function focusInto(el: HTMLElement, selector?: string): void {
  const target =
    (selector && el.querySelector<HTMLElement>(selector)) ||
    el.querySelector<HTMLElement>('[autofocus]') ||
    firstFocusable(el)
  if (target) {
    target.focus()
    return
  }
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1')
  el.focus()
}

function restoreFocus(id: string): void {
  const opener = openers.get(id)
  openers.delete(id)
  if (opener instanceof HTMLElement && opener.isConnected) {
    opener.focus()
    return
  }
  document.getElementById('editor-container')?.focus()
}

export function useOverlays(): {
  register(entry: OverlayEntry, initialFocus?: string): () => void
  stack: Readonly<Ref<OverlayEntry[]>>
  top: ComputedRef<OverlayEntry | null>
  indexOf(id: string): number
} {
  const top = computed(() => stack.value[stack.value.length - 1] ?? null)

  function indexOf(id: string): number {
    return stack.value.findIndex((e) => e.id === id)
  }

  function register(entry: OverlayEntry, initialFocus?: string): () => void {
    ensureListener()
    openers.set(entry.id, document.activeElement)
    stack.value = [...stack.value, entry]
    syncInert()
    nextTick(() => {
      const el = entry.el()
      if (el && indexOf(entry.id) !== -1) focusInto(el, initialFocus)
    })
    return () => {
      if (indexOf(entry.id) === -1) return
      stack.value = stack.value.filter((e) => e.id !== entry.id)
      syncInert()
      restoreFocus(entry.id)
    }
  }

  return { register, stack: readonly(stack) as Readonly<Ref<OverlayEntry[]>>, top, indexOf }
}
