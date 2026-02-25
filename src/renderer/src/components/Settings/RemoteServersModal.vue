<script setup lang="ts">
import { ref, watch, computed, nextTick } from 'vue'
import {
  X,
  Check,
  AlertCircle,
  Loader2,
  Terminal,
  Globe,
  ArrowLeft,
  Plus,
  Pencil,
  Trash2
} from 'lucide-vue-next'
import { useProjectStore } from '../../stores/projectStore'
import type {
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
}>()

const projectStore = useProjectStore()

// View state
const view = ref<'list' | 'edit'>('list')
const editingId = ref<string | null>(null) // null = adding new

// Form state (for a single config being edited)
const form = ref({
  label: '',
  environment: 'staging' as SshEnvironment,
  host: '',
  port: 22,
  user: '',
  authMethod: 'agent' as 'agent' | 'key',
  keyPath: '',
  remotePath: '',
  remotePhpPath: 'php'
})

// SSH config hosts from ~/.ssh/config
const sshConfigHosts = ref<
  { name: string; hostname?: string; user?: string; port?: number; identityFile?: string }[]
>([])

// Test connection state
const isSshTesting = ref(false)
const sshTestResult = ref<SshTestResult | null>(null)
const sshTestResultRef = ref<HTMLElement | null>(null)

// Save state
const isSaving = ref(false)

// Configs from the reactive store (always fresh)
const configs = computed(() => props.project?.sshConfigs ?? [])

// Whether the form has minimum required fields
const canSave = computed(() => form.value.host && form.value.user && form.value.remotePath)

// Current SSH settings for test connection
const currentSshSettings = computed<SshSettings | undefined>(() => {
  if (!canSave.value) return undefined
  return {
    host: form.value.host,
    port: form.value.port || 22,
    user: form.value.user,
    authMethod: form.value.authMethod,
    keyPath: form.value.authMethod === 'key' ? form.value.keyPath : undefined,
    remotePath: form.value.remotePath,
    remotePhpPath: form.value.remotePhpPath || 'php',
    label: form.value.label || undefined,
    environment: form.value.environment
  }
})

// Environment badge helper
function envBadgeClass(env?: SshEnvironment) {
  switch (env) {
    case 'production':
      return 'bg-red-500/20 text-red-400'
    case 'staging':
      return 'bg-orange-500/20 text-orange-400'
    case 'testing':
      return 'bg-blue-500/20 text-blue-400'
    case 'development':
      return 'bg-emerald-500/20 text-emerald-400'
    default:
      return 'bg-orange-500/20 text-orange-400'
  }
}

// Reset form to defaults
function resetForm() {
  form.value = {
    label: '',
    environment: 'staging',
    host: '',
    port: 22,
    user: '',
    authMethod: 'agent',
    keyPath: '',
    remotePath: '',
    remotePhpPath: 'php'
  }
  sshTestResult.value = null
}

// Start adding a new config
function startAdd() {
  editingId.value = null
  resetForm()
  view.value = 'edit'
}

// Start editing an existing config
function startEdit(config: SshConfig) {
  editingId.value = config.id
  form.value = {
    label: config.label || '',
    environment: config.environment || 'staging',
    host: config.host || '',
    port: config.port || 22,
    user: config.user || '',
    authMethod: config.authMethod || 'agent',
    keyPath: config.keyPath || '',
    remotePath: config.remotePath || '',
    remotePhpPath: config.remotePhpPath || 'php'
  }
  sshTestResult.value = null
  view.value = 'edit'
}

// Go back to list
function backToList() {
  view.value = 'list'
  sshTestResult.value = null
}

// Save the current form (add or update)
async function handleSave() {
  if (!props.project || !canSave.value) return

  isSaving.value = true

  try {
    // Read FRESH configs from the reactive store
    const currentConfigs = [...(props.project.sshConfigs ?? [])].map((c) => ({ ...c }))

    // Build the config from form
    const config: SshConfig = {
      id: editingId.value ?? crypto.randomUUID(),
      host: form.value.host,
      port: form.value.port || 22,
      user: form.value.user,
      authMethod: form.value.authMethod,
      keyPath: form.value.authMethod === 'key' ? form.value.keyPath : undefined,
      remotePath: form.value.remotePath,
      remotePhpPath: form.value.remotePhpPath || 'php',
      label: form.value.label || undefined,
      environment: form.value.environment
    }

    // Replace existing or append new
    const idx = currentConfigs.findIndex((c) => c.id === config.id)
    if (idx >= 0) {
      currentConfigs[idx] = config
    } else {
      currentConfigs.push(config)
    }

    // Persist via IPC
    await window.electronAPI.updateProjectSshConfigs(props.project.id, currentConfigs)

    // Refresh the store so the list updates
    await projectStore.loadProjects()

    // Return to list view
    view.value = 'list'
  } catch (err) {
    console.error('Failed to save SSH config:', err)
  } finally {
    isSaving.value = false
  }
}

// Delete a config
async function handleDelete(id: string) {
  if (!props.project) return

  try {
    const currentConfigs = (props.project.sshConfigs ?? [])
      .filter((c) => c.id !== id)
      .map((c) => ({ ...c }))

    await window.electronAPI.updateProjectSshConfigs(
      props.project.id,
      currentConfigs.length > 0 ? currentConfigs : undefined
    )

    await projectStore.loadProjects()
  } catch (err) {
    console.error('Failed to delete SSH config:', err)
  }
}

// Apply selected SSH config host to form fields
function applySshConfigHost(hostName: string) {
  const host = sshConfigHosts.value.find((h) => h.name === hostName)
  if (!host) return

  form.value.host = host.name
  if (host.user) form.value.user = host.user
  if (host.port) form.value.port = host.port
  if (host.identityFile) {
    form.value.authMethod = 'key'
    form.value.keyPath = host.identityFile
  }
  if (!form.value.label) {
    form.value.label = host.name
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
    form.value.keyPath = filePath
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
    nextTick(() =>
      sshTestResultRef.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    )
  }
}

// Load SSH config hosts on open
async function onOpen() {
  view.value = 'list'
  sshTestResult.value = null
  try {
    sshConfigHosts.value = await window.electronAPI.getSshConfigHosts()
  } catch {
    sshConfigHosts.value = []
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
    if (view.value === 'edit') {
      backToList()
    } else {
      handleClose()
    }
  }
}

// Watch for modal open/close
watch(
  () => props.show,
  (isOpen) => {
    if (isOpen) {
      onOpen()
      window.addEventListener('keydown', handleKeydown)
    } else {
      window.removeEventListener('keydown', handleKeydown)
    }
  }
)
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
              <button
                v-if="view === 'edit'"
                class="p-1 rounded theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
                @click="backToList"
              >
                <ArrowLeft class="w-4 h-4" />
              </button>
              <Terminal v-else class="w-4 h-4 theme-text-muted" />
              <span class="text-sm font-medium theme-text-primary">
                <template v-if="view === 'list'">Remote Servers</template>
                <template v-else-if="editingId">Edit Server</template>
                <template v-else>Add Server</template>
              </span>
            </div>
            <button
              class="p-1.5 rounded theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
              @click="handleClose"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- ==================== LIST VIEW ==================== -->
          <template v-if="view === 'list'">
            <div class="p-4 space-y-3 max-h-[60vh] overflow-y-auto">
              <!-- Empty state -->
              <div
                v-if="configs.length === 0"
                class="flex flex-col items-center justify-center py-8"
              >
                <Globe class="w-8 h-8 theme-text-muted mb-2 opacity-50" />
                <p class="text-sm theme-text-muted">No remote servers configured</p>
                <p class="text-xs theme-text-muted mt-1">
                  Add a server to run Tinker on production or staging
                </p>
              </div>

              <!-- Config list -->
              <div v-else class="space-y-1.5">
                <div
                  v-for="config in configs"
                  :key="config.id"
                  class="group flex items-center gap-2 px-3 py-2.5 rounded-lg border theme-border hover:theme-bg-hover transition-colors"
                >
                  <span
                    class="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded-full flex-shrink-0"
                    :class="envBadgeClass(config.environment)"
                  >
                    {{ (config.environment || 'stag').slice(0, 4) }}
                  </span>
                  <div class="flex-1 min-w-0">
                    <div class="text-sm font-medium theme-text-primary truncate">
                      {{ config.label || config.host || 'Unnamed' }}
                    </div>
                    <div class="text-xs theme-text-muted truncate">
                      {{ config.user }}@{{ config.host }}:{{ config.port || 22 }}
                    </div>
                  </div>
                  <button
                    type="button"
                    class="p-1.5 rounded theme-text-muted opacity-0 group-hover:opacity-100 hover:theme-text-primary hover:theme-bg-hover transition-all"
                    title="Edit"
                    @click="startEdit(config)"
                  >
                    <Pencil class="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    class="p-1.5 rounded text-red-500/60 opacity-0 group-hover:opacity-100 hover:text-red-400 hover:bg-red-500/10 transition-all"
                    title="Delete"
                    @click="handleDelete(config.id)"
                  >
                    <Trash2 class="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <!-- List footer -->
            <div class="flex items-center justify-between px-4 py-3 border-t theme-border theme-bg-primary">
              <button
                type="button"
                class="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium theme-accent-bg rounded transition-colors"
                style="color: var(--accent-text)"
                @click="startAdd"
              >
                <Plus class="w-3.5 h-3.5" />
                Add Server
              </button>
              <button
                type="button"
                class="px-4 py-1.5 text-sm theme-text-secondary hover:theme-text-primary hover:theme-bg-hover rounded transition-colors"
                @click="handleClose"
              >
                Close
              </button>
            </div>
          </template>

          <!-- ==================== EDIT VIEW ==================== -->
          <template v-else>
            <div class="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
              <!-- SSH Config Host Selector -->
              <div v-if="sshConfigHosts.length > 0">
                <label class="block text-xs font-medium theme-text-muted mb-1"
                  >Import from SSH config</label
                >
                <select
                  class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  @change="
                    (e) => {
                      const val = (e.target as HTMLSelectElement).value
                      if (val) applySshConfigHost(val)
                      ;(e.target as HTMLSelectElement).value = ''
                    }
                  "
                >
                  <option value="">Select a host from ~/.ssh/config...</option>
                  <option v-for="host in sshConfigHosts" :key="host.name" :value="host.name">
                    {{ host.name
                    }}{{ host.hostname ? ` (${host.hostname})` : ''
                    }}{{ host.user ? ` - ${host.user}` : '' }}
                  </option>
                </select>
              </div>

              <!-- Label + Environment -->
              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="block text-xs font-medium theme-text-muted mb-1">Label</label>
                  <input
                    v-model="form.label"
                    type="text"
                    placeholder="My Server"
                    class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  />
                </div>
                <div>
                  <label class="block text-xs font-medium theme-text-muted mb-1"
                    >Environment</label
                  >
                  <select
                    v-model="form.environment"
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
                    v-model="form.host"
                    type="text"
                    placeholder="192.168.1.100 or ssh-alias"
                    class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  />
                </div>
                <div>
                  <label class="block text-xs font-medium theme-text-muted mb-1">Port</label>
                  <input
                    v-model.number="form.port"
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
                  v-model="form.user"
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
                  v-model="form.authMethod"
                  class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                >
                  <option value="agent">SSH Agent (recommended)</option>
                  <option value="key">Key File</option>
                </select>
              </div>

              <!-- Key File Path -->
              <div v-if="form.authMethod === 'key'">
                <label class="block text-xs font-medium theme-text-muted mb-1">Key File</label>
                <div class="flex gap-2">
                  <input
                    v-model="form.keyPath"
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
                  v-model="form.remotePath"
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
                  v-model="form.remotePhpPath"
                  type="text"
                  placeholder="php"
                  class="w-full px-3 py-2 text-sm rounded-lg theme-bg-primary theme-text-primary theme-border border focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                />
              </div>

              <!-- Test Connection Button -->
              <div class="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  class="flex items-center gap-2 px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded hover:theme-bg-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  :disabled="isSshTesting || !canSave"
                  @click="testSshConnection"
                >
                  <Loader2 v-if="isSshTesting" class="w-4 h-4 animate-spin" />
                  <Terminal v-else class="w-4 h-4" />
                  {{ isSshTesting ? 'Testing...' : 'Test Connection' }}
                </button>
              </div>

              <!-- Test Result -->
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
                  <p
                    v-if="sshTestResult.connected && sshTestResult.artisanFound"
                    class="text-green-500"
                  >
                    SSH connected! PHP {{ sshTestResult.phpVersion || 'unknown' }}, Laravel
                    {{ sshTestResult.laravelVersion || 'unknown' }}
                  </p>
                  <p
                    v-else-if="sshTestResult.connected && !sshTestResult.artisanFound"
                    class="text-red-500"
                  >
                    SSH connected but artisan not found at {{ form.remotePath }}
                  </p>
                  <p v-else class="text-red-500">{{ sshTestResult.error }}</p>
                </div>
              </div>
            </div>

            <!-- Edit footer -->
            <div
              class="flex items-center justify-end px-4 py-3 border-t theme-border theme-bg-primary"
            >
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="px-4 py-1.5 text-sm theme-text-secondary hover:theme-text-primary hover:theme-bg-hover rounded transition-colors"
                  @click="backToList"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  class="px-4 py-1.5 text-sm font-medium theme-accent-bg rounded transition-colors disabled:opacity-50"
                  style="color: var(--accent-text)"
                  :disabled="isSaving || !canSave"
                  @click="handleSave"
                >
                  <span v-if="isSaving" class="flex items-center gap-1.5">
                    <Loader2 class="w-4 h-4 animate-spin" />
                    Saving...
                  </span>
                  <span v-else>{{ editingId ? 'Update' : 'Add' }}</span>
                </button>
              </div>
            </div>
          </template>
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
