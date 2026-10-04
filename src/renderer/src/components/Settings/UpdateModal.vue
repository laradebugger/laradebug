<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { Download, RotateCcw, Loader2 } from 'lucide-vue-next'
import BaseModal from '../UI/BaseModal.vue'
import { Marked } from 'marked'
import appIcon from '../../assets/icon.png'
import { sanitizeHtml } from '../../utils/safeHtml'
import type { UpdateStatus } from '../../../../preload/index'

const show = ref(false)
const updateStatus = ref<UpdateStatus>({ state: 'idle' })
const appVersion = ref('')

const marked = new Marked()

// Computed for display
const newVersion = computed(() => updateStatus.value.info?.version || 'Unknown')
const downloadProgress = computed(() => updateStatus.value.progress?.percent || 0)

// Render release notes (GitHub release body) as markdown. electron-updater may
// deliver releaseNotes as a string or as an array of { version, note } entries.
const releaseNotesHtml = computed(() => {
  const notes = updateStatus.value.info?.releaseNotes
  let raw = ''
  if (typeof notes === 'string') {
    raw = notes
  } else if (Array.isArray(notes)) {
    raw = notes
      .map((n) => (n.version ? `## ${n.version}\n\n${n.note ?? ''}` : n.note ?? ''))
      .join('\n\n')
  }
  raw = raw.trim()
  if (!raw) return null
  return sanitizeHtml(marked.parse(raw) as string)
})

const isDownloading = computed(() => updateStatus.value.state === 'downloading')
const isDownloaded = computed(() => updateStatus.value.state === 'downloaded')

// Actions
async function downloadUpdate() {
  try {
    await window.electronAPI.updateDownload()
  } catch (error) {
    console.error('Failed to download update:', error)
  }
}

function installUpdate() {
  window.electronAPI.updateInstall()
}

function dismiss() {
  show.value = false
}

// Cleanup function
let cleanupListener: (() => void) | null = null

onMounted(async () => {
  // Get app version
  const info = await window.electronAPI.getAppInfo()
  appVersion.value = info.version

  // Listen for update status changes
  cleanupListener = window.electronAPI.onUpdateStatus((status) => {
    updateStatus.value = status

    // Show modal when update is available
    if (status.state === 'available') {
      show.value = true
    }
  })
})

onUnmounted(() => {
  cleanupListener?.()
})
</script>

<template>
  <BaseModal :open="show" title="Update available" size="md" @close="dismiss()">
    <template #header>
      <span class="flex items-center gap-2 text-[11px] theme-text-muted">
        <img :src="appIcon" alt="" class="h-4 w-4 rounded" />
        A new version of Laradebug is ready
      </span>
    </template>
          <!-- Content -->
          <div class="p-6">
            <!-- Version info -->
            <div class="flex items-center justify-between p-4 rounded-lg theme-bg-tertiary mb-4">
              <div>
                <p class="text-xs theme-text-muted uppercase tracking-wider mb-1">Current</p>
                <p class="text-sm font-mono theme-text-secondary">v{{ appVersion }}</p>
              </div>
              <div class="text-2xl theme-text-muted">→</div>
              <div>
                <p class="text-xs theme-text-muted uppercase tracking-wider mb-1">New</p>
                <p class="text-sm font-mono text-amber-400 font-semibold">v{{ newVersion }}</p>
              </div>
            </div>

            <!-- What's new / changelog -->
            <div class="mb-4">
              <p class="text-xs theme-text-muted uppercase tracking-wider mb-2">What's new</p>
              <div
                v-if="releaseNotesHtml"
                class="changelog max-h-48 overflow-auto p-3 rounded-lg theme-bg-tertiary text-sm theme-text-secondary"
                v-html="releaseNotesHtml"
              ></div>
              <p v-else class="text-sm theme-text-muted italic">No release notes provided.</p>
            </div>

            <!-- Download progress -->
            <div v-if="isDownloading" class="mb-4">
              <div v-if="downloadProgress > 0">
                <div class="flex items-center justify-between text-xs theme-text-muted mb-2">
                  <span>Downloading update...</span>
                  <span>{{ Math.round(downloadProgress) }}%</span>
                </div>
                <div class="w-full h-2 theme-bg-tertiary rounded-full overflow-hidden">
                  <div
                    class="h-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all duration-300"
                    :style="{ width: `${downloadProgress}%` }"
                  ></div>
                </div>
              </div>
              <div v-else class="flex items-center gap-2 text-xs theme-text-muted">
                <Loader2 class="w-4 h-4 animate-spin text-amber-400" />
                <span>Preparing download...</span>
              </div>
            </div>

            <!-- Downloaded message -->
            <div v-if="isDownloaded" class="flex items-center gap-2 p-3 rounded-lg bg-green-500/10 border border-green-500/30 mb-4">
              <RotateCcw class="w-4 h-4 text-green-400" />
              <span class="text-sm text-green-400">Download complete! Ready to install.</span>
            </div>
          </div>

    <template #footer>
      <button
        @click="dismiss"
        class="mr-auto px-3 py-1 text-xs theme-text-secondary hover:theme-text-primary hover:theme-bg-hover rounded transition-colors"
      >
        Later
      </button>
      <!-- Download button -->
      <button
        v-if="!isDownloading && !isDownloaded"
        @click="downloadUpdate"
        class="flex items-center gap-1.5 px-3 py-1 text-xs font-medium theme-accent-bg rounded transition-colors"
        style="color: var(--accent-text)"
      >
        <Download class="w-3.5 h-3.5" />
        Download now
      </button>
      <!-- Install button -->
      <button
        v-if="isDownloaded"
        @click="installUpdate"
        class="flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-[var(--success-color)] text-white transition-colors"
      >
        <RotateCcw class="w-3.5 h-3.5" />
        Restart and update
      </button>
    </template>
  </BaseModal>
</template>
