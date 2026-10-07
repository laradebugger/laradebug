import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import GeneralPage from './GeneralPage.vue'
import EditorPage from './EditorPage.vue'
import CapturePage from './CapturePage.vue'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../stores/settingsStore'
import { useNoticeStore } from '../../../stores/noticeStore'

let updateSetting: ReturnType<typeof vi.spyOn>
let updateSettings: ReturnType<typeof vi.spyOn>

describe('app preference pages', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = new Proxy({}, { get: () => () => () => {} }) as never
    const s = useSettingsStore()
    updateSetting = vi.spyOn(s, 'updateSetting').mockResolvedValue()
    updateSettings = vi.spyOn(s, 'updateSettings').mockResolvedValue()
  })

  it('Capture: a toggle saves on click, a number on blur, a slider on release', async () => {
    const w = mount(CapturePage)
    await w.get('[aria-label="Auto-start server"]').trigger('click')
    expect(updateSetting).toHaveBeenCalledWith('rayAutoStart', false)
    const port = w.get('input[aria-label="Server port"]')
    await port.setValue('2351')
    expect(updateSetting).not.toHaveBeenCalledWith('rayPort', expect.anything())
    await port.setValue('23999')
    await port.trigger('blur')
    expect(updateSetting).toHaveBeenCalledWith('rayPort', 23999)
    const timeout = w.get('input[aria-label="Execution timeout"]')
    await timeout.setValue('60000')
    await timeout.trigger('change')
    expect(updateSetting).toHaveBeenCalledWith('defaultTimeout', 60000)
    const kb = w.get('input[aria-label="String length"]')
    await kb.setValue('64')
    await kb.trigger('blur')
    expect(updateSetting).toHaveBeenCalledWith(
      'valueCapture',
      expect.objectContaining({ maxString: 64000 })
    )
  })

  it('Capture: an invalid port is not saved; a failed save says so', async () => {
    const w = mount(CapturePage)
    await w.get('input[aria-label="Server port"]').setValue('80')
    await w.get('input[aria-label="Server port"]').trigger('blur')
    expect(updateSetting).not.toHaveBeenCalled()
    updateSetting.mockRejectedValueOnce(new Error('disk full'))
    await w.get('[aria-label="Auto-start server"]').trigger('click')
    await flushPromises()
    expect(useNoticeStore().notices.at(-1)?.message).toContain('disk full')
  })

  it('Capture resets only its own settings', async () => {
    const w = mount(CapturePage)
    await (w.vm as unknown as { reset: () => Promise<void> }).reset()
    expect(updateSettings).toHaveBeenCalledWith({
      rayAutoStart: DEFAULT_SETTINGS.rayAutoStart,
      rayPort: DEFAULT_SETTINGS.rayPort,
      defaultTimeout: DEFAULT_SETTINGS.defaultTimeout,
      debuggerGracePeriod: DEFAULT_SETTINGS.debuggerGracePeriod,
      valueCapture: DEFAULT_SETTINGS.valueCapture,
      hideEmptyCaptures: true
    })
  })

  it('Capture: hiding the empty capture column is on, also when never stored, and saves on click', async () => {
    delete (useSettingsStore().settings as { hideEmptyCaptures?: boolean }).hideEmptyCaptures
    const w = mount(CapturePage)
    const toggle = w.get('[aria-label="Hide the capture column until it has something"]')
    expect(toggle.attributes('aria-pressed')).toBe('true')
    await toggle.trigger('click')
    expect(updateSetting).toHaveBeenCalledWith('hideEmptyCaptures', false)
  })

  it('Editor: the font saves on change, size and line height step within their bounds', async () => {
    const s = useSettingsStore()
    s.settings.editorFontSize = 24
    const w = mount(EditorPage)
    await w.get('select[aria-label="Font family"]').setValue('Fira Code')
    expect(updateSetting).toHaveBeenCalledWith('editorFontFamily', 'Fira Code')
    await w.get('[aria-label="Larger font"]').trigger('click')
    expect(updateSetting).not.toHaveBeenCalledWith('editorFontSize', 25)
    await w.get('[aria-label="Smaller font"]').trigger('click')
    expect(updateSetting).toHaveBeenCalledWith('editorFontSize', 23)
    await w.get('[aria-label="Taller lines"]').trigger('click')
    expect(updateSetting).toHaveBeenCalledWith('editorLineHeight', 24)
    await (w.vm as unknown as { reset: () => Promise<void> }).reset()
    expect(updateSettings).toHaveBeenCalledWith({
      editorFontFamily: DEFAULT_SETTINGS.editorFontFamily,
      editorFontSize: DEFAULT_SETTINGS.editorFontSize,
      editorLineHeight: DEFAULT_SETTINGS.editorLineHeight
    })
  })

  it('General: theme, external editor with its custom command, and the experimental switcher', async () => {
    const s = useSettingsStore()
    const w = mount(GeneralPage)
    await w.get('select[aria-label="Theme"]').setValue('light')
    expect(updateSetting).toHaveBeenCalledWith('theme', 'light')
    expect(w.find('input[aria-label="Custom command"]').exists()).toBe(false)
    s.settings.externalEditor = 'custom'
    await flushPromises()
    await w.get('input[aria-label="Custom command"]').setValue('nvim')
    await w.get('input[aria-label="Custom command"]').trigger('blur')
    expect(updateSetting).toHaveBeenCalledWith('externalEditorCustomCommand', 'nvim')
    await w.get('[aria-label="Database connection switcher"]').trigger('click')
    expect(updateSetting).toHaveBeenCalledWith('featureFlags', { databaseConnectionSwitcher: true })
  })
})
