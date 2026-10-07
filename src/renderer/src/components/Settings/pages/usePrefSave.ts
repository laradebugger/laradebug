import { computed, ref } from 'vue'
import type { AppSettings, DockerSettings } from '@shared/types'
import { useSettingsStore } from '../../../stores/settingsStore'
import { useProjectStore } from '../../../stores/projectStore'
import { notify } from '../../../stores/noticeStore'

/**
 * A failed save, as a signal: a field that just committed reads the stored value again, so the
 * dialog never shows a value that was not saved. Fields still being typed in are left alone.
 */
export const prefSaveFailures = ref(0)
export function prefSaveFailed(): void {
  prefSaveFailures.value++
}
/** The fields' side: true when this field committed in the last few seconds */
export const RECENT_COMMIT_MS = 5000

/**
 * How a preference page writes: one setting at a time, through the store, the moment it changes.
 * A failed write says so under the dialog's header; the control reads the stored value again.
 */
export function usePrefSave() {
  const store = useSettingsStore()
  const failed = (e: unknown) => {
    prefSaveFailed()
    notify({
      kind: 'error',
      scope: 'preferences',
      message: `Not saved: ${e instanceof Error ? e.message : String(e)}`
    })
  }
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

/**
 * How a project page writes: the open project's execution settings as a patch, so a page never
 * drops a field another page owns. Fails the same way as an app setting.
 */
export function useProjectPrefSave() {
  const projects = useProjectStore()
  const project = computed(() => projects.activeProject)
  async function saveDocker(patch: Partial<DockerSettings>): Promise<void> {
    if (!project.value) return
    try {
      await projects.updateDocker(project.value.id, patch)
    } catch (e) {
      prefSaveFailed()
      notify({
        kind: 'error',
        scope: 'preferences',
        message: `Not saved: ${e instanceof Error ? e.message : String(e)}`
      })
    }
  }
  return { project, saveDocker }
}
