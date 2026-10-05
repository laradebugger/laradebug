import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import RunCodeModal from './RunCodeModal.vue'

describe('RunCodeModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    window.electronAPI = {} as never
  })

  it('shows the code numbered and highlighted, with the asked line marked, and Copy · Insert', async () => {
    const write = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: write },
      configurable: true
    })
    const w = mount(RunCodeModal, {
      props: {
        code: '$u = User::first();\n$u->posts()->count();\n$u',
        model: 'claude-sonnet-4-5',
        line: 2
      },
      attachTo: '#app'
    })
    const overlay = document.getElementById('overlays')!
    expect(overlay.textContent).toContain('Code the assistant ran')
    expect(overlay.textContent).toContain('sonnet')
    const lines = overlay.querySelectorAll('[data-test="code-line"]')
    expect(lines).toHaveLength(3)
    expect(lines[1].classList.contains('line-hit')).toBe(true)
    expect(lines[0].classList.contains('line-hit')).toBe(false)
    expect(lines[1].textContent).toContain('2')
    expect(lines[1].textContent).toContain('posts')
    expect(overlay.querySelector('.hljs-variable')).not.toBeNull()
    ;(overlay.querySelector('[data-test="code-copy"]') as HTMLButtonElement).click()
    expect(write).toHaveBeenCalledWith('$u = User::first();\n$u->posts()->count();\n$u')
    ;(overlay.querySelector('[data-test="code-insert"]') as HTMLButtonElement).click()
    expect(w.emitted('insert')).toEqual([['$u = User::first();\n$u->posts()->count();\n$u']])
    ;(overlay.querySelector('[aria-label="Close"]') as HTMLButtonElement).click()
    expect(w.emitted('close')).toHaveLength(1)
  })
})
