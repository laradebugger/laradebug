<script setup lang="ts">
import { ref, watch, computed, toRaw, nextTick } from 'vue'
import { X, Check, AlertCircle, Loader2, Terminal, Globe } from 'lucide-vue-next'

const dockerIconPath = './icons/files/docker.svg'
import type {
  DockerSettings,
  DockerDetectionResult,
  ExecutionMode,
  Project,
  SshSettings,
  SshConfig,
  SshTestResult,
  SshEnvironment
} from '@shared/types'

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

// Test connection state
const isTesting = ref(false)
const testResult = ref<{
  success: boolean
  phpVersion?: string
  laravelVersion?: string
  error?: string
} | null>(null)

// SSH configs (working copy of the array)
const sshConfigs = ref<SshConfig[]>([])
const editingConfigId = ref<string | null>(null)

// SSH form state (for the currently editing config)
const sshHost = ref('')
const sshPort = ref(22)
const sshUser = ref('')
const sshAuthMethod = ref<'agent' | 'key'>('agent')
const sshKeyPath = ref('')
const sshRemotePath = ref('')
const sshRemotePhpPath = ref('php')
const sshLabel = ref('')
const sshEnvironment = ref<SshEnvironment>('staging')

// SSH config hosts from ~/.ssh/config
const sshConfigHosts = ref<{ name: string; hostname?: string; user?: string; port?: number; identityFile?: string }[]>([])

// SSH test connection state
const isSshTesting = ref(false)
const sshTestResult = ref<SshTestResult | null>(null)

// Current SSH settings as object (for the form being edited)
const currentSshSettings = computed<SshSettings | undefined>(() => {
  if (!sshHost.value || !sshUser.value || !sshRemotePath.value) {
    return undefined
  }

  return {
    host: sshHost.value,
    port: sshPort.value || 22,
    user: sshUser.value,
    authMethod: sshAuthMethod.value,
    keyPath: sshAuthMethod.value === 'key' ? sshKeyPath.value : undefined,
    remotePath: sshRemotePath.value,
    remotePhpPath: sshRemotePhpPath.value || 'php',
    label: sshLabel.value || undefined,
    environment: sshEnvironment.value
  }
})

// Save form fields back to the sshConfigs array for the currently editing config
function saveFormToConfigs() {
  if (!editingConfigId.value) return
  const idx = sshConfigs.value.findIndex((c) => c.id === editingConfigId.value)
  if (idx === -1) return
  sshConfigs.value[idx] = {
    id: editingConfigId.value,
    host: sshHost.value,
    port: sshPort.value || 22,
    user: sshUser.value,
    authMethod: sshAuthMethod.value,
    keyPath: sshAuthMethod.value === 'key' ? sshKeyPath.value : undefined,
    remotePath: sshRemotePath.value,
    remotePhpPath: sshRemotePhpPath.value || 'php',
    label: sshLabel.value || undefined,
    environment: sshEnvironment.value
  }
}

// Load a config from array into form fields
function loadConfigToForm(config: SshConfig) {
  sshHost.value = config.host || ''
  sshPort.value = config.port || 22
  sshUser.value = config.user || ''
  sshAuthMethod.value = config.authMethod || 'agent'
  sshKeyPath.value = config.keyPath || ''
  sshRemotePath.value = config.remotePath || ''
  sshRemotePhpPath.value = config.remotePhpPath || 'php'
  sshLabel.value = config.label || ''
  sshEnvironment.value = config.environment || 'staging'
  sshTestResult.value = null
}

function selectConfigForEditing(id: string) {
  // Save current form to array first
  saveFormToConfigs()
  editingConfigId.value = id
  const config = sshConfigs.value.find((c) => c.id === id)
  if (config) {
    loadConfigToForm(config)
  }
}

function addNewConfig() {
  saveFormToConfigs()
  const newConfig: SshConfig = {
    id: crypto.randomUUID(),
    host: '',
    port: 22,
    user: '',
    authMethod: 'agent',
    remotePath: '',
    remotePhpPath: 'php',
    label: '',
    environment: 'staging'
  }
  sshConfigs.value.push(newConfig)
  editingConfigId.value = newConfig.id
  loadConfigToForm(newConfig)
}

function removeConfig(id: string) {
  sshConfigs.value = sshConfigs.value.filter((c) => c.id !== id)
  if (editingConfigId.value === id) {
    // Select next available or clear
    if (sshConfigs.value.length > 0) {
      selectConfigForEditing(sshConfigs.value[0].id)
    } else {
      editingConfigId.value = null
      sshHost.value = ''
      sshPort.value = 22
      sshUser.value = ''
      sshAuthMethod.value = 'agent'
      sshKeyPath.value = ''
      sshRemotePath.value = ''
      sshRemotePhpPath.value = 'php'
      sshLabel.value = ''
      sshEnvironment.value = 'staging'
    }
  }
}

// Saving state
const isSaving = ref(false)

// Scroll-to refs for test result banners
const dockerTestResultRef = ref<HTMLElement | null>(null)
const sshTestResultRef = ref<HTMLElement | null>(null)

// Available services from detection
const availableServices = computed(() => detection.value?.services || [])

// Current Docker settings as object
const currentSettings = computed<DockerSettings | undefined>(() => {
  if (executionMode.value === 'local') {
    return undefined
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
    // Load existing SSH configs (deep clone)
    const existingConfigs = props.project.sshConfigs
    if (existingConfigs && existingConfigs.length > 0) {
      sshConfigs.value = existingConfigs.map((c) => ({ ...c }))
      // Select first config for editing
      editingConfigId.value = sshConfigs.value[0].id
      loadConfigToForm(sshConfigs.value[0])
    } else {
      sshConfigs.value = []
      editingConfigId.value = null
      sshHost.value = ''
      sshPort.value = 22
      sshUser.value = ''
      sshAuthMethod.value = 'agent'
      sshKeyPath.value = ''
      sshRemotePath.value = ''
      sshRemotePhpPath.value = 'php'
      sshLabel.value = ''
      sshEnvironment.value = 'staging'
    }
    sshTestResult.value = null

    // Load SSH config hosts
    try {
      sshConfigHosts.value = await window.electronAPI.getSshConfigHosts()
    } catch {
      sshConfigHosts.value = []
    }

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
  } catch (err) {
    console.error('Failed to detect Docker config:', err)
  } finally {
    isDetecting.value = false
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

// Apply selected SSH config host to form fields
function applySshConfigHost(hostName: string) {
  const host = sshConfigHosts.value.find((h) => h.name === hostName)
  if (!host) return

  sshHost.value = host.name
  if (host.user) sshUser.value = host.user
  if (host.port) sshPort.value = host.port
  if (host.identityFile) {
    sshAuthMethod.value = 'key'
    sshKeyPath.value = host.identityFile
  }
  if (!sshLabel.value) {
    sshLabel.value = host.name
  }
  sshTestResult.value = null
}

// Browse for SSH key file
async function browseKeyFile() {
  const filePath = await window.electronAPI.selectFile({
    title: 'Select SSH Key File',
    showHiddenFiles: true
  })
  if (filePath) {
    sshKeyPath.value = filePath
  }
}

// Test SSH connection
async function testSshConnection() {
  if (!currentSshSettings.value) return

  isSshTesting.value = true
  sshTestResult.value = null

  try {
    sshTestResult.value = await window.electronAPI.testSshConnection(currentSshSettings.value)
  } catch (err) {
    sshTestResult.value = {
      connected: false,
      artisanFound: false,
      error: err instanceof Error ? err.message : 'Unknown error'
    }
  } finally {
    isSshTesting.value = false
    nextTick(() => sshTestResultRef.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }
}

// Save settings
async function saveSettings() {
  if (!props.project) return

  isSaving.value = true

  try {
    // Save current form to configs array before persisting
    saveFormToConfigs()

    await window.electronAPI.updateProjectDocker(props.project.id, currentSettings.value)

    // Filter out configs with incomplete required fields and unwrap reactive proxies
    const validConfigs = toRaw(sshConfigs.value)
      .filter((c) => c.host && c.user && c.remotePath)
      .map((c) => ({ ...toRaw(c) }))
    await window.electronAPI.updateProjectSshConfigs(
      props.project.id,
      validConfigs.length > 0 ? validConfigs : undefined
    )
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

// Reset test result when mode changes
watch(executionMode, () => {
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

              <!-- SSH Remote Server Section -->
              <div class="space-y-3 pt-3 border-t theme-border">
                <div class="flex items-center gap-2">
                  <Terminal class="w-4 h-4 theme-text-muted" />
                  <label class="text-xs font-medium theme-text-muted uppercase tracking-wide">
                    Remote Servers (SSH)
                  </label>
                </div>
                <p class="text-xs theme-text-muted">
                  Configure remote servers to run Tinker commands against production or staging
                  data.
                </p>

                <!-- Config list -->
                <div v-if="sshConfigs.length > 0" class="space-y-1">
                  <div
                    v-for="config in sshConfigs"
                    :key="config.id"
                    class="flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer transition-colors"
                    :class="
                      editingConfigId === config.id
                        ? 'border-accent theme-bg-primary'
                        : 'theme-border hover:theme-bg-hover'
                    "
                    @click="selectConfigForEditing(config.id)"
                  >
                    <Globe class="w-3.5 h-3.5 theme-text-muted flex-shrink-0" />
                    <span
                      class="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded-full flex-shrink-0"
                      :class="{
                        'bg-red-500/20 text-red-400': config.environment === 'production',
                        'bg-orange-500/20 text-orange-400': config.environment === 'staging',
                        'bg-blue-500/20 text-blue-400': config.environment === 'testing',
                        'bg-emerald-500/20 text-emerald-400': config.environment === 'development' || !config.environment
                      }"
                    >
                      {{ (config.environment || 'staging').slice(0, 4) }}
                    </span>
                    <div class="flex-1 min-w-0">
                      <span class="text-sm font-medium theme-text-primary">
                        {{ config.label || config.host || 'New remote' }}
                      </span>
                      <span v-if="config.host && config.label" class="text-xs theme-text-muted ml-1">
                        ({{ config.user ? config.user + '@' : '' }}{{ config.host }})
                      </span>
                    </div>
                    <button
                      type="button"
                      class="p-1 rounded text-red-500/60 hover:text-red-400 hover:bg-red-500/10 transition-colors flex-shrink-0"
                      title="Remove"
                      @click.stop="removeConfig(config.id)"
                    >
                      <X class="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <!-- Add Remote Server button -->
                <button
                  type="button"
                  class="flex items-center gap-2 px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded hover:theme-bg-hover transition-colors"
                  @click="addNewConfig"
                >
                  + Add Remote Server
                </button>

                <!-- Edit form (only shown when a config is selected) -->
                <template v-if="editingConfigId">
                  <!-- SSH Config Host Selector -->
                  <div v-if="sshConfigHosts.length > 0">
                    <label class="block text-xs font-medium theme-text-muted mb-1">Import from SSH config</label>
                    <select
                      class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                      @change="(e) => { const val = (e.target as HTMLSelectElement).value; if (val) applySshConfigHost(val); (e.target as HTMLSelectElement).value = '' }"
                    >
                      <option value="">Select a host from ~/.ssh/config...</option>
                      <option v-for="host in sshConfigHosts" :key="host.name" :value="host.name">
                        {{ host.name }}{{ host.hostname ? ` (${host.hostname})` : '' }}{{ host.user ? ` - ${host.user}` : '' }}
                      </option>
                    </select>
                  </div>

                  <!-- Label + Environment -->
                  <div class="grid grid-cols-2 gap-3">
                    <div>
                      <label class="block text-xs font-medium theme-text-muted mb-1">Label</label>
                      <input
                        v-model="sshLabel"
                        type="text"
                        placeholder="My Server"
                        class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <label class="block text-xs font-medium theme-text-muted mb-1">Environment</label>
                      <select
                        v-model="sshEnvironment"
                        class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                      >
                        <option value="production">Production</option>
                        <option value="staging">Staging</option>
                        <option value="testing">Testing</option>
                        <option value="development">Development</option>
                      </select>
                    </div>
                  </div>

                  <!-- Host + Port -->
                  <div class="grid grid-cols-3 gap-3">
                    <div class="col-span-2">
                      <label class="block text-xs font-medium theme-text-muted mb-1">Host</label>
                      <input
                        v-model="sshHost"
                        type="text"
                        placeholder="192.168.1.100 or ssh-alias"
                        class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <label class="block text-xs font-medium theme-text-muted mb-1">Port</label>
                      <input
                        v-model.number="sshPort"
                        type="number"
                        placeholder="22"
                        class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                      />
                    </div>
                  </div>

                  <!-- Username -->
                  <div>
                    <label class="block text-xs font-medium theme-text-muted mb-1">Username</label>
                    <input
                      v-model="sshUser"
                      type="text"
                      placeholder="deploy"
                      class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                    />
                  </div>

                  <!-- Auth Method -->
                  <div>
                    <label class="block text-xs font-medium theme-text-muted mb-1"
                      >Authentication</label
                    >
                    <select
                      v-model="sshAuthMethod"
                      class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                    >
                      <option value="agent">SSH Agent (recommended)</option>
                      <option value="key">Key File</option>
                    </select>
                  </div>

                  <!-- Key File Path -->
                  <div v-if="sshAuthMethod === 'key'">
                    <label class="block text-xs font-medium theme-text-muted mb-1">Key File</label>
                    <div class="flex gap-2">
                      <input
                        v-model="sshKeyPath"
                        type="text"
                        placeholder="~/.ssh/id_rsa"
                        class="flex-1 px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                      />
                      <button
                        type="button"
                        class="flex items-center gap-2 px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded hover:theme-bg-hover transition-colors"
                        @click.stop="browseKeyFile"
                      >
                        Browse
                      </button>
                    </div>
                  </div>

                  <!-- Remote Project Path -->
                  <div>
                    <label class="block text-xs font-medium theme-text-muted mb-1"
                      >Remote Project Path</label
                    >
                    <input
                      v-model="sshRemotePath"
                      type="text"
                      placeholder="/var/www/myapp/current"
                      class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                    />
                    <p class="text-xs theme-text-muted mt-1">
                      For Envoyer/Deployer, use the <code>current</code> symlink path
                    </p>
                  </div>

                  <!-- Remote PHP Path -->
                  <div>
                    <label class="block text-xs font-medium theme-text-muted mb-1"
                      >PHP Path (on server)</label
                    >
                    <input
                      v-model="sshRemotePhpPath"
                      type="text"
                      placeholder="php"
                      class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                    />
                  </div>

                  <!-- SSH Test Connection Button + Result -->
                  <div class="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      class="flex items-center gap-2 px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded hover:theme-bg-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      :disabled="isSshTesting || !sshHost || !sshUser || !sshRemotePath"
                      @click="testSshConnection"
                    >
                      <Loader2 v-if="isSshTesting" class="w-4 h-4 animate-spin" />
                      <Terminal v-else class="w-4 h-4" />
                      {{ isSshTesting ? 'Testing...' : 'Test Connection' }}
                    </button>
                  </div>

                  <!-- SSH Test Result -->
                  <div
                    ref="sshTestResultRef"
                    v-if="sshTestResult"
                    class="flex items-start gap-2 p-3 rounded-lg text-xs"
                    :class="
                      sshTestResult.connected && sshTestResult.artisanFound
                        ? 'bg-green-500/10'
                        : 'bg-red-500/10'
                    "
                  >
                    <Check
                      v-if="sshTestResult.connected && sshTestResult.artisanFound"
                      class="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5"
                    />
                    <AlertCircle v-else class="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                    <div class="space-y-0.5">
                      <p v-if="sshTestResult.connected && sshTestResult.artisanFound" class="text-green-500">
                        SSH connected! PHP {{ sshTestResult.phpVersion || 'unknown' }}, Laravel
                        {{ sshTestResult.laravelVersion || 'unknown' }}
                      </p>
                      <p v-else-if="sshTestResult.connected && !sshTestResult.artisanFound" class="text-red-500">
                        SSH connected but artisan not found at {{ sshRemotePath }}
                      </p>
                      <p v-else class="text-red-500">{{ sshTestResult.error }}</p>
                    </div>
                  </div>
                </template>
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
