<script setup lang="ts">
import { ref, onMounted } from 'vue'
import {
  Folder,
  FolderDown,
  Monitor,
  Image as ImageIcon,
  Check,
  ShieldAlert,
  Loader2,
  ExternalLink
} from 'lucide-vue-next'
import { useSettingsStore } from '../../stores/settingsStore'
import type { ProtectedFolder, FolderAccessStatus } from '@shared/types'

defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const settingsStore = useSettingsStore()

type Row = {
  key: ProtectedFolder
  name: string
  rationale: string
  icon: typeof Folder
}

const ROWS: Row[] = [
  {
    key: 'documents',
    name: 'Documents',
    rationale: 'Claude may read Laravel projects or related files stored in ~/Documents.',
    icon: Folder
  },
  {
    key: 'downloads',
    name: 'Downloads',
    rationale: "So Claude can analyze logs, dumps, or SQL files you've downloaded.",
    icon: FolderDown
  },
  {
    key: 'desktop',
    name: 'Desktop',
    rationale:
      'Many devs keep working projects on the Desktop; Claude needs permission to read them there.',
    icon: Monitor
  },
  {
    key: 'pictures',
    name: 'Pictures',
    rationale: 'Claude may read screenshots or images you reference in a conversation.',
    icon: ImageIcon
  }
]

const status = ref<Record<ProtectedFolder, FolderAccessStatus>>({
  documents: 'not_requested',
  downloads: 'not_requested',
  desktop: 'not_requested',
  pictures: 'not_requested'
})
const paths = ref<Record<ProtectedFolder, string>>({
  documents: '',
  downloads: '',
  desktop: '',
  pictures: ''
})
const pending = ref<ProtectedFolder | null>(null)

onMounted(async () => {
  try {
    const snapshot = await window.electronAPI.permissionsGetStatus()
    status.value = snapshot.status
    paths.value = snapshot.paths
  } catch (error) {
    console.error('Failed to load permission status:', error)
  }
})

async function grant(folder: ProtectedFolder): Promise<void> {
  if (pending.value) return
  pending.value = folder
  try {
    const result = await window.electronAPI.permissionsRequest(folder)
    status.value[folder] = result
  } catch (error) {
    console.error(`Failed to request ${folder} access:`, error)
  } finally {
    pending.value = null
  }
}

async function openSystemSettings(): Promise<void> {
  try {
    await window.electronAPI.permissionsOpenSystemSettings()
  } catch (error) {
    console.error('Failed to open System Settings:', error)
  }
}

async function close(): Promise<void> {
  try {
    await window.electronAPI.permissionsMarkModalShown()
    await settingsStore.loadSettings()
  } catch (error) {
    console.error('Failed to mark permissions modal as shown:', error)
  }
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="show" class="fixed inset-0 z-[100] flex items-center justify-center">
        <div class="absolute inset-0 bg-black/70 backdrop-blur-sm" @click="close" />

        <div
          class="relative w-full max-w-xl mx-4 theme-bg-primary rounded-xl shadow-2xl border theme-border overflow-hidden"
        >
          <div class="p-8">
            <div class="flex items-start gap-3 mb-4">
              <div
                class="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center flex-shrink-0"
              >
                <ShieldAlert class="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 class="text-lg font-bold theme-text-primary">
                  Grant Claude Code access to your files
                </h2>
                <p class="text-sm theme-text-secondary mt-1">
                  Claude Code runs as a subprocess that may read files in your home folders. macOS
                  requires your consent for each protected folder. Denial is fine — the agent still
                  works for everything else.
                </p>
              </div>
            </div>

            <div class="space-y-2 my-6">
              <div
                v-for="row in ROWS"
                :key="row.key"
                class="flex items-start gap-3 p-3 rounded-lg border theme-border theme-bg-secondary"
              >
                <component :is="row.icon" class="w-5 h-5 theme-text-secondary mt-0.5 flex-shrink-0" />
                <div class="flex-1 min-w-0">
                  <div class="flex items-center gap-2">
                    <span class="font-medium theme-text-primary">{{ row.name }}</span>
                    <span
                      v-if="status[row.key] === 'granted'"
                      class="text-xs px-1.5 py-0.5 rounded bg-green-500/15 text-green-400"
                    >
                      Granted
                    </span>
                    <span
                      v-else-if="status[row.key] === 'denied'"
                      class="text-xs px-1.5 py-0.5 rounded bg-red-500/15 text-red-400"
                    >
                      Denied
                    </span>
                    <span
                      v-else
                      class="text-xs px-1.5 py-0.5 rounded theme-bg-tertiary theme-text-muted"
                    >
                      Not requested
                    </span>
                  </div>
                  <p class="text-xs theme-text-secondary mt-0.5">{{ row.rationale }}</p>
                  <p v-if="paths[row.key]" class="text-[11px] theme-text-muted mt-0.5 font-mono">
                    {{ paths[row.key] }}
                  </p>
                </div>
                <div class="flex-shrink-0">
                  <button
                    v-if="status[row.key] === 'granted'"
                    class="btn btn-secondary text-xs px-2 py-1 inline-flex items-center gap-1 opacity-60 cursor-default"
                    disabled
                  >
                    <Check class="w-3.5 h-3.5" />
                    Granted
                  </button>
                  <button
                    v-else-if="status[row.key] === 'denied'"
                    class="btn btn-secondary text-xs px-2 py-1 inline-flex items-center gap-1"
                    @click="openSystemSettings"
                  >
                    <ExternalLink class="w-3.5 h-3.5" />
                    Open Settings
                  </button>
                  <button
                    v-else
                    class="btn btn-primary text-xs px-2 py-1 inline-flex items-center gap-1"
                    :disabled="pending !== null"
                    @click="grant(row.key)"
                  >
                    <Loader2 v-if="pending === row.key" class="w-3.5 h-3.5 animate-spin" />
                    Grant access
                  </button>
                </div>
              </div>
            </div>

            <div class="text-xs theme-text-muted mb-2">
              Tip: when you click <strong>Grant access</strong>, macOS will show its own permission
              dialog. Click <em>OK</em> to allow.
            </div>
            <div class="text-xs theme-text-muted mb-4">
              macOS may also ask separately about <strong>network volumes</strong> and
              <strong>removable drives</strong> if your project lives on one. Those prompts fire
              automatically the first time Claude Code touches such a location — there's no way to
              pre-flight them.
            </div>

            <div class="flex justify-end gap-2">
              <button class="btn btn-secondary" @click="close">Skip for now</button>
              <button class="btn btn-primary" @click="close">Done</button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
