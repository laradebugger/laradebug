<script setup lang="ts">
import { computed } from 'vue'
import { X, Database, Globe, Bug, ScrollText } from 'lucide-vue-next'
import { useSessionStore } from '../../stores/sessionStore'
import { useProjectStore } from '../../stores/projectStore'
import { useHttpStore } from '../../stores/httpStore'
import { useDebuggerStore } from '../../stores/debuggerStore'
import { usePailStore } from '../../stores/pailStore'

const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'toggleDebugger'): void
  (e: 'togglePail'): void
}>()

const sessionStore = useSessionStore()
const projectStore = useProjectStore()
const httpStore = useHttpStore()
const debuggerStore = useDebuggerStore()
const pailStore = usePailStore()

const activeSession = computed(() => sessionStore.activeSession)

function handleToggleSql() {
  if (projectStore.activeProject) {
    sessionStore.toggleSqlPanel(projectStore.activeProject.id)
  }
}

function handleToggleHttp() {
  httpStore.toggleEnabled()
}

function handleToggleDebugger() {
  emit('toggleDebugger')
}

function handleTogglePail() {
  emit('togglePail')
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show"
        class="fixed inset-0 z-50 flex items-center justify-center"
      >
        <!-- Backdrop -->
        <div
          class="absolute inset-0 bg-black/60 backdrop-blur-sm"
          @click="emit('close')"
        ></div>

        <!-- Modal -->
        <div
          class="relative w-full max-w-md m-4 theme-bg-secondary rounded-lg shadow-xl border theme-border"
        >
          <!-- Header -->
          <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
            <h2 class="text-sm font-semibold theme-text-primary">Capture Settings</h2>
            <button
              class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
              @click="emit('close')"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- Content -->
          <div class="p-4 space-y-4">
            <p class="text-xs theme-text-muted">
              Configure what data to capture when running code.
            </p>

            <!-- SQL Queries -->
            <div class="flex items-start gap-3 p-3 rounded-lg theme-bg-tertiary/50">
              <Database class="w-5 h-5 theme-text-secondary flex-shrink-0 mt-0.5" />
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between">
                  <span class="text-sm font-medium theme-text-primary">SQL Queries</span>
                  <label class="cursor-pointer">
                    <div
                      class="relative w-9 h-5 rounded-full transition-colors"
                      :class="activeSession?.showSqlPanel ? 'theme-accent-bg' : 'theme-bg-primary'"
                      @click="handleToggleSql"
                    >
                      <div
                        class="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm"
                        :class="activeSession?.showSqlPanel ? 'translate-x-4' : 'translate-x-0.5'"
                      ></div>
                    </div>
                  </label>
                </div>
                <p class="text-xs theme-text-muted mt-1">
                  Capture all database queries executed by your code, including timing and bindings.
                </p>
              </div>
            </div>

            <!-- HTTP Requests -->
            <div class="flex items-start gap-3 p-3 rounded-lg theme-bg-tertiary/50">
              <Globe class="w-5 h-5 theme-text-secondary flex-shrink-0 mt-0.5" />
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between">
                  <span class="text-sm font-medium theme-text-primary">HTTP Requests</span>
                  <label class="cursor-pointer">
                    <div
                      class="relative w-9 h-5 rounded-full transition-colors"
                      :class="httpStore.isEnabled ? 'theme-accent-bg' : 'theme-bg-primary'"
                      @click="handleToggleHttp"
                    >
                      <div
                        class="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm"
                        :class="httpStore.isEnabled ? 'translate-x-4' : 'translate-x-0.5'"
                      ></div>
                    </div>
                  </label>
                </div>
                <p class="text-xs theme-text-muted mt-1">
                  Capture outgoing HTTP requests made via Laravel's HTTP client.
                </p>
              </div>
            </div>

            <!-- Debugger -->
            <div class="flex items-start gap-3 p-3 rounded-lg theme-bg-tertiary/50">
              <Bug class="w-5 h-5 theme-text-secondary flex-shrink-0 mt-0.5" />
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between">
                  <span class="text-sm font-medium theme-text-primary">Debugger</span>
                  <label class="cursor-pointer">
                    <div
                      class="relative w-9 h-5 rounded-full transition-colors"
                      :class="debuggerStore.isListening ? 'theme-accent-bg' : 'theme-bg-primary'"
                      @click="handleToggleDebugger"
                    >
                      <div
                        class="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm"
                        :class="debuggerStore.isListening ? 'translate-x-4' : 'translate-x-0.5'"
                      ></div>
                    </div>
                  </label>
                </div>
                <p class="text-xs theme-text-muted mt-1">
                  Listen for ray() and dump() calls. Requires spatie/ray or laradumps package.
                </p>
              </div>
            </div>

            <!-- Logs -->
            <div class="flex items-start gap-3 p-3 rounded-lg theme-bg-tertiary/50">
              <ScrollText class="w-5 h-5 theme-text-secondary flex-shrink-0 mt-0.5" />
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between">
                  <span class="text-sm font-medium theme-text-primary">Laravel Logs</span>
                  <label class="cursor-pointer">
                    <div
                      class="relative w-9 h-5 rounded-full transition-colors"
                      :class="pailStore.isEnabled ? 'theme-accent-bg' : 'theme-bg-primary'"
                      @click="handleTogglePail"
                    >
                      <div
                        class="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform shadow-sm"
                        :class="pailStore.isEnabled ? 'translate-x-4' : 'translate-x-0.5'"
                      ></div>
                    </div>
                  </label>
                </div>
                <p class="text-xs theme-text-muted mt-1">
                  Tail Laravel logs in real-time using Pail. Requires laravel/pail package.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: all 0.2s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from .relative,
.modal-leave-to .relative {
  transform: scale(0.95);
}
</style>
