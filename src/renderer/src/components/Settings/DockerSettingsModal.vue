<script setup lang="ts">
import { ref, watch, computed, nextTick } from 'vue'
import { X, Check, AlertCircle, Loader2 } from 'lucide-vue-next'

const dockerIconPath = './icons/files/docker.svg'
import type {
  DockerSettings,
  DockerDetectionResult,
  DetectedPhp,
  ExecutionMode,
  Project
} from '@shared/types'

const CUSTOM_PHP_SENTINEL = '__custom__'

const props = defineProps<{
  show: boolean
  project: Project | null
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

// Detection result
const detection = ref<DockerDetectionResult | null>(null)
const isDetecting = ref(false)

// Form state
const executionMode = ref<ExecutionMode>('local')
const composePath = ref('')
const composeService = ref('')
const containerName = ref('')
const phpPath = ref('php')
const workDir = ref('/var/www/html')

// Local PHP version picker state
const availablePhpVersions = ref<DetectedPhp[]>([])
const isDiscoveringPhp = ref(false)
const localPhpSelection = ref<string>('') // '' = system default; path or CUSTOM_PHP_SENTINEL
const customLocalPhpPath = ref<string>('')

const resolvedLocalPhpPath = computed<string>(() => {
  if (localPhpSelection.value === CUSTOM_PHP_SENTINEL) {
    return customLocalPhpPath.value.trim()
  }
  return localPhpSelection.value
})

const defaultPhpLabel = computed<string>(() => {
  const def = availablePhpVersions.value.find((p) => p.isDefault)
  return def ? `auto-detected: PHP ${def.version}` : 'auto-detected'
})

// Test connection state
const isTesting = ref(false)
const testResult = ref<{
  success: boolean
  phpVersion?: string
  laravelVersion?: string
  error?: string
} | null>(null)

// Saving state
const isSaving = ref(false)

// Scroll-to ref for test result banner
const dockerTestResultRef = ref<HTMLElement | null>(null)

// Available services from detection
const availableServices = computed(() => detection.value?.services || [])

// Current Docker settings as object
const currentSettings = computed<DockerSettings | undefined>(() => {
  if (executionMode.value === 'local') {
    const localPath = resolvedLocalPhpPath.value
    if (!localPath) return undefined
    return {
      executionMode: 'local',
      localPhpPath: localPath
    }
  }

  const settings: DockerSettings = {
    executionMode: executionMode.value
  }

  if (executionMode.value === 'sail') {
    if (composeService.value) {
      settings.composeService = composeService.value
    }
  } else if (executionMode.value === 'docker-compose') {
    if (composePath.value) settings.composePath = composePath.value
    if (composeService.value) settings.composeService = composeService.value
    if (phpPath.value && phpPath.value !== 'php') settings.phpPath = phpPath.value
    if (workDir.value && workDir.value !== '/var/www/html') settings.workDir = workDir.value
  } else if (executionMode.value === 'docker') {
    if (containerName.value) settings.containerName = containerName.value
    if (phpPath.value && phpPath.value !== 'php') settings.phpPath = phpPath.value
    if (workDir.value && workDir.value !== '/var/www/html') settings.workDir = workDir.value
  }

  return settings
})

// Load existing settings and detect Docker config
async function loadSettings() {
  if (!props.project) return

  isDetecting.value = true
  testResult.value = null

  try {
    // Detect Docker configuration
    detection.value = await window.electronAPI.detectDocker(props.project.path)

    // Load existing project Docker settings
    const existingSettings = props.project.docker

    if (existingSettings) {
      executionMode.value = existingSettings.executionMode
      composePath.value = existingSettings.composePath || ''
      composeService.value = existingSettings.composeService || ''
      containerName.value = existingSettings.containerName || ''
      phpPath.value = existingSettings.phpPath || 'php'
      workDir.value = existingSettings.workDir || '/var/www/html'
    } else {
      // Set defaults based on detection
      executionMode.value = 'local'
      composePath.value = detection.value.dockerComposeFiles[0] || ''
      composeService.value = detection.value.defaultService || ''
      containerName.value = ''
      phpPath.value = 'php'
      workDir.value = '/var/www/html'

      // Auto-suggest Sail if detected
      if (detection.value.hasSail && detection.value.sailServiceName) {
        executionMode.value = 'sail'
        composeService.value = detection.value.sailServiceName
      }
    }

    // Discover installed PHP versions on the host (in parallel with the rest of the modal)
    void loadPhpVersions(existingSettings?.localPhpPath || '')
  } catch (err) {
    console.error('Failed to detect Docker config:', err)
  } finally {
    isDetecting.value = false
  }
}

async function loadPhpVersions(savedPath: string) {
  isDiscoveringPhp.value = true
  try {
    const versions = await window.electronAPI.discoverPhpVersions()
    availablePhpVersions.value = versions

    if (savedPath) {
      const matched = versions.find((v) => v.path === savedPath)
      if (matched) {
        localPhpSelection.value = matched.path
        customLocalPhpPath.value = ''
      } else {
        localPhpSelection.value = CUSTOM_PHP_SENTINEL
        customLocalPhpPath.value = savedPath
      }
    } else {
      localPhpSelection.value = ''
      customLocalPhpPath.value = ''
    }
  } catch (err) {
    console.error('Failed to discover PHP versions:', err)
    availablePhpVersions.value = []
    if (savedPath) {
      localPhpSelection.value = CUSTOM_PHP_SENTINEL
      customLocalPhpPath.value = savedPath
    }
  } finally {
    isDiscoveringPhp.value = false
  }
}

// Test connection
async function testConnection() {
  if (!props.project) return

  isTesting.value = true
  testResult.value = null

  try {
    testResult.value = await window.electronAPI.testDockerConnection(
      props.project.path,
      currentSettings.value
    )
  } catch (err) {
    testResult.value = {
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error'
    }
  } finally {
    isTesting.value = false
    nextTick(() => dockerTestResultRef.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }
}

// Save settings (Docker only)
async function saveSettings() {
  if (!props.project) return

  isSaving.value = true

  try {
    await window.electronAPI.updateProjectDocker(props.project.id, currentSettings.value)
    emit('saved')
    emit('close')
  } catch (err) {
    console.error('Failed to save settings:', err)
  } finally {
    isSaving.value = false
  }
}

// Handle close
function handleClose() {
  emit('close')
}

function handleBackdropClick(e: MouseEvent) {
  if (e.target === e.currentTarget) {
    handleClose()
  }
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    handleClose()
  }
}

// Watch for modal open
watch(
  () => props.show,
  (isOpen) => {
    if (isOpen) {
      loadSettings()
      window.addEventListener('keydown', handleKeydown)
    } else {
      window.removeEventListener('keydown', handleKeydown)
      testResult.value = null
    }
  }
)

// Reset test result when mode or local PHP selection changes
watch(executionMode, () => {
  testResult.value = null
})

watch([localPhpSelection, customLocalPhpPath], () => {
  testResult.value = null
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show"
        class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        @click="handleBackdropClick"
      >
        <div
          class="theme-bg-secondary border theme-border rounded-lg shadow-2xl w-full max-w-md overflow-hidden"
        >
          <!-- Header -->
          <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
            <div class="flex items-center gap-2">
              <img :src="dockerIconPath" alt="Docker" class="w-4 h-4" />
              <span class="text-sm font-medium theme-text-primary">Execution Environment</span>
            </div>
            <button
              class="p-1.5 rounded theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
              @click="handleClose"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- Content -->
          <div class="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
            <!-- Loading State -->
            <div v-if="isDetecting" class="flex items-center justify-center py-8">
              <Loader2 class="w-6 h-6 animate-spin theme-text-muted" />
              <span class="ml-2 text-sm theme-text-muted">Detecting Docker configuration...</span>
            </div>

            <template v-else>
              <!-- Detection Info -->
              <div
                v-if="detection?.hasSail || detection?.hasDockerCompose"
                class="flex items-start gap-2 p-3 rounded-lg theme-bg-primary text-xs"
              >
                <Check class="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5" />
                <div class="theme-text-secondary">
                  <p v-if="detection.hasSail">Laravel Sail detected in this project</p>
                  <p v-else-if="detection.hasDockerCompose">Docker Compose configuration found</p>
                </div>
              </div>

              <!-- Execution Mode Selection -->
              <div class="space-y-2">
                <label class="text-xs font-medium theme-text-muted uppercase tracking-wide">
                  Run commands using
                </label>

                <!-- Local PHP -->
                <label
                  class="flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors"
                  :class="
                    executionMode === 'local'
                      ? 'border-accent theme-bg-primary'
                      : 'theme-border hover:theme-bg-hover'
                  "
                >
                  <input
                    v-model="executionMode"
                    type="radio"
                    value="local"
                    class="mt-0.5 accent-[var(--accent)]"
                  />
                  <div class="flex-1 min-w-0">
                    <span class="text-sm font-medium theme-text-primary">Local PHP</span>
                    <p class="text-xs theme-text-muted mt-0.5">
                      Run commands using local PHP installation
                    </p>
                  </div>
                </label>

                <!-- PHP Version Picker (Local mode only) -->
                <div v-if="executionMode === 'local'" class="pl-7 pr-1 space-y-2">
                  <label class="block text-xs font-medium theme-text-muted mb-1">
                    PHP version
                  </label>
                  <select
                    v-model="localPhpSelection"
                    :disabled="isDiscoveringPhp"
                    class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)] disabled:opacity-50"
                  >
                    <option value="">
                      System default ({{ defaultPhpLabel }})
                    </option>
                    <option
                      v-for="php in availablePhpVersions"
                      :key="php.path"
                      :value="php.path"
                    >
                      {{ php.label }}{{ php.isDefault ? ' (default)' : '' }}
                    </option>
                    <option :value="CUSTOM_PHP_SENTINEL">Custom path…</option>
                  </select>

                  <input
                    v-if="localPhpSelection === CUSTOM_PHP_SENTINEL"
                    v-model="customLocalPhpPath"
                    type="text"
                    placeholder="/path/to/php"
                    class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  />

                  <p v-if="isDiscoveringPhp" class="text-xs theme-text-muted">
                    Discovering installed PHP versions…
                  </p>
                </div>

                <!-- Laravel Sail -->
                <label
                  v-if="detection?.hasSail"
                  class="flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors"
                  :class="
                    executionMode === 'sail'
                      ? 'border-accent theme-bg-primary'
                      : 'theme-border hover:theme-bg-hover'
                  "
                >
                  <input
                    v-model="executionMode"
                    type="radio"
                    value="sail"
                    class="mt-0.5 accent-[var(--accent)]"
                  />
                  <div class="flex-1 min-w-0">
                    <span class="text-sm font-medium theme-text-primary">Laravel Sail</span>
                    <p class="text-xs theme-text-muted mt-0.5">
                      Run commands inside Sail container
                    </p>
                  </div>
                </label>

                <!-- Docker Compose -->
                <label
                  v-if="detection?.hasDockerCompose"
                  class="flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors"
                  :class="
                    executionMode === 'docker-compose'
                      ? 'border-accent theme-bg-primary'
                      : 'theme-border hover:theme-bg-hover'
                  "
                >
                  <input
                    v-model="executionMode"
                    type="radio"
                    value="docker-compose"
                    class="mt-0.5 accent-[var(--accent)]"
                  />
                  <div class="flex-1 min-w-0">
                    <span class="text-sm font-medium theme-text-primary">Docker Compose</span>
                    <p class="text-xs theme-text-muted mt-0.5">
                      Run commands via docker compose exec
                    </p>
                  </div>
                </label>

                <!-- Plain Docker -->
                <label
                  class="flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors"
                  :class="
                    executionMode === 'docker'
                      ? 'border-accent theme-bg-primary'
                      : 'theme-border hover:theme-bg-hover'
                  "
                >
                  <input
                    v-model="executionMode"
                    type="radio"
                    value="docker"
                    class="mt-0.5 accent-[var(--accent)]"
                  />
                  <div class="flex-1 min-w-0">
                    <span class="text-sm font-medium theme-text-primary">Docker Container</span>
                    <p class="text-xs theme-text-muted mt-0.5">
                      Run commands in a specific container
                    </p>
                  </div>
                </label>
              </div>

              <!-- Docker Compose Options -->
              <div v-if="executionMode === 'docker-compose'" class="space-y-3 pt-2">
                <!-- Only show service dropdown if there are multiple services -->
                <div v-if="availableServices.length > 1">
                  <label class="block text-xs font-medium theme-text-muted mb-1">Service</label>
                  <select
                    v-model="composeService"
                    class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  >
                    <option v-for="service in availableServices" :key="service" :value="service">
                      {{ service }}
                    </option>
                  </select>
                </div>

                <div>
                  <label class="block text-xs font-medium theme-text-muted mb-1"
                    >Compose file</label
                  >
                  <input
                    v-model="composePath"
                    type="text"
                    placeholder="docker-compose.yml"
                    class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  />
                </div>
              </div>

              <!-- Plain Docker Options -->
              <div v-if="executionMode === 'docker'" class="space-y-3 pt-2">
                <div>
                  <label class="block text-xs font-medium theme-text-muted mb-1"
                    >Container name</label
                  >
                  <input
                    v-model="containerName"
                    type="text"
                    placeholder="my-laravel-container"
                    class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  />
                </div>
              </div>

              <!-- Advanced Options (for Docker modes) -->
              <div
                v-if="executionMode !== 'local' && executionMode !== 'sail'"
                class="space-y-3 pt-2 border-t theme-border"
              >
                <p class="text-xs font-medium theme-text-muted uppercase tracking-wide pt-2">
                  Advanced
                </p>
                <div class="grid grid-cols-2 gap-3">
                  <div>
                    <label class="block text-xs font-medium theme-text-muted mb-1">PHP path</label>
                    <input
                      v-model="phpPath"
                      type="text"
                      placeholder="php"
                      class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label class="block text-xs font-medium theme-text-muted mb-1"
                      >Working dir</label
                    >
                    <input
                      v-model="workDir"
                      type="text"
                      placeholder="/var/www/html"
                      class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                    />
                  </div>
                </div>
              </div>

              <!-- Test Result (Docker) -->
              <div
                ref="dockerTestResultRef"
                v-if="testResult"
                class="flex items-start gap-2 p-3 rounded-lg text-xs"
                :class="testResult.success ? 'bg-green-500/10' : 'bg-red-500/10'"
              >
                <Check
                  v-if="testResult.success"
                  class="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5"
                />
                <AlertCircle v-else class="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                <div>
                  <p v-if="testResult.success" class="text-green-500">
                    Connection successful! PHP {{ testResult.phpVersion }}, Laravel
                    {{ testResult.laravelVersion }}
                  </p>
                  <p v-else class="text-red-500">{{ testResult.error }}</p>
                </div>
              </div>
            </template>
          </div>

          <!-- Footer -->
          <div
            class="flex items-center justify-between px-4 py-3 border-t theme-border theme-bg-primary"
          >
            <button
              type="button"
              class="flex items-center gap-2 px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded hover:theme-bg-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              :disabled="isTesting || isDetecting"
              @click="testConnection"
            >
              <Loader2 v-if="isTesting" class="w-4 h-4 animate-spin" />
              {{ isTesting ? 'Testing...' : 'Test Connection' }}
            </button>

            <div class="flex items-center gap-2">
              <button
                type="button"
                class="px-4 py-1.5 text-sm theme-text-secondary hover:theme-text-primary hover:theme-bg-hover rounded transition-colors"
                @click="handleClose"
              >
                Cancel
              </button>
              <button
                type="button"
                class="px-4 py-1.5 text-sm font-medium theme-accent-bg rounded transition-colors disabled:opacity-50"
                style="color: var(--accent-text)"
                :disabled="
                  isSaving || isDetecting || (executionMode === 'docker' && !containerName)
                "
                @click="saveSettings"
              >
                <span v-if="isSaving" class="flex items-center gap-1.5">
                  <Loader2 class="w-4 h-4 animate-spin" />
                  Saving...
                </span>
                <span v-else>Save</span>
              </button>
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
  transition: opacity 0.15s ease;
}

.modal-enter-active > div,
.modal-leave-active > div {
  transition: transform 0.15s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from > div,
.modal-leave-to > div {
  transform: scale(0.95);
}
</style>
