<script setup lang="ts">
import { AlertTriangle, Settings, RefreshCw, PowerOff } from 'lucide-vue-next'
import BaseModal from './BaseModal.vue'

defineProps<{
  show: boolean
  port: number
}>()

const emit = defineEmits<{
  close: []
  openSettings: []
  retry: []
  disableAutoStart: []
}>()

</script>

<template>
  <BaseModal :open="show" title="Port conflict" size="sm" @close="emit('close')">
    <template #header>
      <span class="flex items-center gap-1.5 text-[11px] theme-text-muted">
        <AlertTriangle class="h-3.5 w-3.5 text-[var(--warning-color)]" />
        Ray / LaraDumps server
      </span>
    </template>
          <!-- Content -->
          <div class="px-5 py-4">
            <p class="text-sm theme-text-secondary mb-4">
              Port <span class="font-mono font-semibold text-yellow-500">{{ port }}</span> is
              already in use by another application. Ray/Laradump debugging is currently
              unavailable.
            </p>

            <div class="space-y-2">
              <button
                @click="emit('openSettings')"
                class="w-full flex items-center gap-3 px-4 py-3 rounded-lg theme-bg-primary hover:theme-bg-hover border theme-border transition-colors text-left"
              >
                <Settings class="w-5 h-5 text-blue-400" />
                <div>
                  <div class="text-sm font-medium theme-text-primary">Change Port</div>
                  <div class="text-xs theme-text-muted">Configure a different port in settings</div>
                </div>
              </button>

              <button
                @click="emit('retry')"
                class="w-full flex items-center gap-3 px-4 py-3 rounded-lg theme-bg-primary hover:theme-bg-hover border theme-border transition-colors text-left"
              >
                <RefreshCw class="w-5 h-5 text-green-400" />
                <div>
                  <div class="text-sm font-medium theme-text-primary">Try Again</div>
                  <div class="text-xs theme-text-muted">
                    Retry starting the server (if you closed the other app)
                  </div>
                </div>
              </button>

              <button
                @click="emit('disableAutoStart')"
                class="w-full flex items-center gap-3 px-4 py-3 rounded-lg theme-bg-primary hover:theme-bg-hover border theme-border transition-colors text-left"
              >
                <PowerOff class="w-5 h-5 text-gray-400" />
                <div>
                  <div class="text-sm font-medium theme-text-primary">Disable Auto-Start</div>
                  <div class="text-xs theme-text-muted">
                    Don't automatically start the server on launch
                  </div>
                </div>
              </button>
            </div>
          </div>

    <template #footer>
      <p class="flex-1 text-xs theme-text-muted text-center">
        Common culprits: Ray app, another Laradebug instance, or a PHP dev server
      </p>
    </template>
  </BaseModal>
</template>
