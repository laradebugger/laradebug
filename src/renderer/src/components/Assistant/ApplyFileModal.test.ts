import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import ApplyFileModal from './ApplyFileModal.vue'

const api = { readFile: vi.fn(async () => ({ content: '', editable: false })) }

describe('ApplyFileModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    api.readFile.mockReset()
    window.electronAPI = api as never
  })

  it('shows the change against the file on disk with its counts, and writes only on Write', async () => {
    api.readFile.mockResolvedValueOnce({ content: '<?php\nclass User {}\n', editable: true })
    const w = mount(ApplyFileModal, {
      props: {
        file: 'app/Models/User.php',
        root: '/proj',
        content: '<?php\n/** doc */\nclass User {}\n'
      },
      attachTo: '#app'
    })
    await flushPromises()
    expect(api.readFile).toHaveBeenCalledWith('/proj/app/Models/User.php')
    const overlay = document.getElementById('overlays')!
    expect(overlay.textContent).toContain('app/Models/User.php')
    expect(overlay.querySelector('[data-test="apply-stats"]')!.textContent).toContain('+1')
    expect(overlay.querySelector('[data-test="apply-stats"]')!.textContent).toContain('−0')
    expect(overlay.querySelectorAll('[data-test="diff-add"]')).toHaveLength(1)
    expect(w.emitted('write')).toBeUndefined()
    ;(overlay.querySelector('[data-test="apply-write"]') as HTMLButtonElement).click()
    expect(w.emitted('write')).toEqual([[]])
    ;(overlay.querySelector('[aria-label="Close"]') as HTMLButtonElement).click()
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('shows a file that does not exist yet as a new file, all additions', async () => {
    api.readFile.mockResolvedValueOnce({ content: '', editable: false, missing: true } as never)
    mount(ApplyFileModal, {
      props: { file: 'app/New.php', root: '/proj', content: 'a\nb' },
      attachTo: '#app'
    })
    await flushPromises()
    const overlay = document.getElementById('overlays')!
    expect(overlay.textContent).toContain('new file')
    expect(overlay.querySelectorAll('[data-test="diff-add"]')).toHaveLength(2)
    expect((overlay.querySelector('[data-test="apply-write"]') as HTMLButtonElement).disabled).toBe(
      false
    )
  })

  it('refuses to write over a file that exists but cannot be shown', async () => {
    api.readFile.mockResolvedValueOnce({ content: '[Binary file: .png]', editable: false })
    const w = mount(ApplyFileModal, {
      props: { file: 'public/logo.png', root: '/proj', content: 'a' },
      attachTo: '#app'
    })
    await flushPromises()
    const overlay = document.getElementById('overlays')!
    expect(overlay.textContent).toContain('cannot be shown')
    expect(overlay.textContent).not.toContain('new file')
    expect((overlay.querySelector('[data-test="apply-write"]') as HTMLButtonElement).disabled).toBe(
      true
    )
    ;(overlay.querySelector('[data-test="apply-write"]') as HTMLButtonElement).click()
    expect(w.emitted('write')).toBeUndefined()
  })

  it('cannot write before the diff is there', async () => {
    let release!: (r: unknown) => void
    api.readFile.mockReturnValueOnce(new Promise((r) => (release = r)) as never)
    const w = mount(ApplyFileModal, {
      props: { file: 'app/X.php', root: '/proj', content: 'a' },
      attachTo: '#app'
    })
    await flushPromises()
    const overlay = document.getElementById('overlays')!
    expect((overlay.querySelector('[data-test="apply-write"]') as HTMLButtonElement).disabled).toBe(
      true
    )
    ;(overlay.querySelector('[data-test="apply-write"]') as HTMLButtonElement).click()
    expect(w.emitted('write')).toBeUndefined()
    release({ content: '', editable: false, missing: true })
    await flushPromises()
    expect((overlay.querySelector('[data-test="apply-write"]') as HTMLButtonElement).disabled).toBe(
      false
    )
  })
})
