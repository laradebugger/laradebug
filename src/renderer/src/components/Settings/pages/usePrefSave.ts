import type { AppSettings } from '@shared/types'
import { useSettingsStore } from '../../../stores/settingsStore'
import { notify } from '../../../stores/noticeStore'

/**
 * How a preference page writes: one setting at a time, through the store, the moment it changes.
 * A failed write says so under the dialog's header; the control reads the stored value again.
 */
export function usePrefSave() {
  const store = useSettingsStore()
  const failed = (e: unknown) =>
    notify({
      kind: 'error',
      scope: 'preferences',
      message: `Not saved: ${e instanceof Error ? e.message : String(e)}`
    })
  async function save<K extends keyof AppSettings>(key: K, value: AppSettings[K]): Promise<void> {
    try {
      await store.updateSetting(key, value)
    } catch (e) {
      failed(e)
    }
  }
  async function saveMany(values: Partial<AppSettings>): Promise<void> {
    try {
      await store.updateSettings(values)
    } catch (e) {
      failed(e)
    }
  }
  return { settings: store.settings, store, save, saveMany }
}
