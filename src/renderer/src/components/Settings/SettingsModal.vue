<script setup lang="ts">
import { ref, watch, onMounted } from 'vue'
import { Settings, RefreshCw } from 'lucide-vue-next'
import Modal from '../UI/Modal.vue'
import { useSettingsStore } from '../../stores/settingsStore'

const settingsStore = useSettingsStore()

// Default form values
const defaultForm = {
  rayAutoStart: true,
  rayPort: 23517,
  defaultTimeout: 30000,
  editorFontSize: 14,
  editorLineHeight: 22,
  theme: 'dark' as 'dark' | 'light'
}

// Local form state (to allow editing without immediately saving)
const form = ref({ ...defaultForm })

const isSaving = ref(false)

// Merge settings with defaults to handle missing properties
function syncFormWithSettings() {
  form.value = { ...defaultForm, ...settingsStore.settings }
}

// Sync form with store when modal opens
watch(() => settingsStore.showModal, (isOpen) => {
  if (isOpen) {
    syncFormWithSettings()
  }
})

onMounted(async () => {
  await settingsStore.loadSettings()
  syncFormWithSettings()
})

async function handleSave() {
  isSaving.value = true
  try {
    await settingsStore.updateSettings(form.value)
    settingsStore.closeModal()
  } catch (error) {
    console.error('Failed to save settings:', error)
  } finally {
    isSaving.value = false
  }
}

async function handleReset() {
  await settingsStore.resetSettings()
  syncFormWithSettings()
}

function handleClose() {
  settingsStore.closeModal()
}

// Format timeout for display
function formatTimeout(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  return `${ms / 1000}s`
}
</script>

<template>
  <Modal
    title="Preferences"
    :show="settingsStore.showModal"
    @close="handleClose"
  >
    <div class="space-y-6">
      <!-- Ray Server Section -->
      <div class="space-y-3">
        <div class="flex items-center gap-2 text-xs font-semibold text-zinc-400 uppercase tracking-wide">
          <Settings class="w-3.5 h-3.5" />
          Ray Server
        </div>

        <!-- Auto-start toggle -->
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm text-zinc-200">Auto-start Ray server</label>
            <p class="text-xs text-zinc-500 mt-0.5">Start Ray server automatically when the app launches</p>
          </div>
          <button
            @click="form.rayAutoStart = !form.rayAutoStart"
            :class="[
              'relative w-11 h-6 rounded-full transition-colors',
              form.rayAutoStart ? 'bg-amber-500' : 'bg-zinc-700'
            ]"
          >
            <span
              :class="[
                'absolute top-1 w-4 h-4 rounded-full bg-white transition-all',
                form.rayAutoStart ? 'left-6' : 'left-1'
              ]"
            />
          </button>
        </div>

        <!-- Port input -->
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm text-zinc-200">Ray port</label>
            <p class="text-xs text-zinc-500 mt-0.5">Port for Ray server to listen on</p>
          </div>
          <input
            v-model.number="form.rayPort"
            type="number"
            min="1024"
            max="65535"
            class="w-24 px-2 py-1.5 text-sm bg-zinc-800 border border-zinc-700 rounded text-zinc-200 focus:border-amber-500 focus:outline-none"
          />
        </div>
      </div>

      <!-- Execution Section -->
      <div class="space-y-3 pt-3 border-t border-zinc-800">
        <div class="flex items-center gap-2 text-xs font-semibold text-zinc-400 uppercase tracking-wide">
          Execution
        </div>

        <!-- Default timeout -->
        <div class="py-2">
          <div class="flex items-center justify-between mb-2">
            <div>
              <label class="text-sm text-zinc-200">Default timeout</label>
              <p class="text-xs text-zinc-500 mt-0.5">Maximum execution time for Tinker commands</p>
            </div>
            <span class="text-sm text-zinc-400 font-mono">{{ formatTimeout(form.defaultTimeout) }}</span>
          </div>
          <input
            v-model.number="form.defaultTimeout"
            type="range"
            min="5000"
            max="120000"
            step="5000"
            class="w-full h-2 bg-zinc-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
          />
          <div class="flex justify-between text-[10px] text-zinc-600 mt-1">
            <span>5s</span>
            <span>30s</span>
            <span>60s</span>
            <span>120s</span>
          </div>
        </div>
      </div>

      <!-- Editor Section -->
      <div class="space-y-3 pt-3 border-t border-zinc-800">
        <div class="flex items-center gap-2 text-xs font-semibold text-zinc-400 uppercase tracking-wide">
          Editor
        </div>

        <!-- Font size -->
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm text-zinc-200">Font size</label>
            <p class="text-xs text-zinc-500 mt-0.5">Editor font size in pixels</p>
          </div>
          <div class="flex items-center gap-2">
            <button
              @click="form.editorFontSize = Math.max(10, form.editorFontSize - 1)"
              class="w-7 h-7 flex items-center justify-center rounded bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors"
            >
              -
            </button>
            <span class="w-8 text-center text-sm text-zinc-200 font-mono">{{ form.editorFontSize }}</span>
            <button
              @click="form.editorFontSize = Math.min(24, form.editorFontSize + 1)"
              class="w-7 h-7 flex items-center justify-center rounded bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors"
            >
              +
            </button>
          </div>
        </div>

        <!-- Line height -->
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm text-zinc-200">Line height</label>
            <p class="text-xs text-zinc-500 mt-0.5">Editor line height in pixels</p>
          </div>
          <div class="flex items-center gap-2">
            <button
              @click="form.editorLineHeight = Math.max(16, form.editorLineHeight - 2)"
              class="w-7 h-7 flex items-center justify-center rounded bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors"
            >
              -
            </button>
            <span class="w-8 text-center text-sm text-zinc-200 font-mono">{{ form.editorLineHeight }}</span>
            <button
              @click="form.editorLineHeight = Math.min(40, form.editorLineHeight + 2)"
              class="w-7 h-7 flex items-center justify-center rounded bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors"
            >
              +
            </button>
          </div>
        </div>

        <!-- Theme (disabled for now, only dark theme available) -->
        <div class="flex items-center justify-between py-2 opacity-50">
          <div>
            <label class="text-sm text-zinc-200">Theme</label>
            <p class="text-xs text-zinc-500 mt-0.5">Application color theme (coming soon)</p>
          </div>
          <select
            v-model="form.theme"
            disabled
            class="px-2 py-1.5 text-sm bg-zinc-800 border border-zinc-700 rounded text-zinc-400 cursor-not-allowed"
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="flex items-center justify-between">
        <button
          @click="handleReset"
          class="flex items-center gap-1.5 px-3 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 rounded transition-colors"
        >
          <RefreshCw class="w-3.5 h-3.5" />
          Reset to defaults
        </button>
        <div class="flex items-center gap-2">
          <button
            @click="handleClose"
            class="px-4 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 rounded transition-colors"
          >
            Cancel
          </button>
          <button
            @click="handleSave"
            :disabled="isSaving"
            class="px-4 py-1.5 text-sm font-medium bg-amber-500 hover:bg-amber-400 text-black rounded transition-colors disabled:opacity-50"
          >
            {{ isSaving ? 'Saving...' : 'Save' }}
          </button>
        </div>
      </div>
    </template>
  </Modal>
</template>
