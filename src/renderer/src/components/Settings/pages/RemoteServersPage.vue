<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  Check,
  AlertCircle,
  Loader2,
  Globe,
  ArrowLeft,
  Plus,
  Pencil,
  Trash2
} from 'lucide-vue-next'
import type { SshConfig, SshEnvironment, SshSettings, SshTestResult } from '@shared/types'
import PrefSection from '../parts/PrefSection.vue'
import { useProjectPrefSave } from './usePrefSave'
import { useConfirm } from '../../../composables/useConfirm'
import { notify } from '../../../stores/noticeStore'

// Remote servers: the open project's SSH targets. A list, then a form; ⎋ in the form goes back
// (through the dialog's interceptEscape, wherever focus is)
const { project } = useProjectPrefSave()
const confirm = useConfirm()

const view = ref<'list' | 'edit'>('list')
const editingId = ref<string | null>(null)
const blank = () => ({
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
const form = ref(blank())
// The form as it opened, so leaving can tell whether anything would be lost
let opened = JSON.stringify(blank())
const sshHosts = ref<
  { name: string; hostname?: string; user?: string; port?: number; identityFile?: string }[]
>([])
const testing = ref(false)
const testResult = ref<SshTestResult | null>(null)
const saving = ref(false)

const configs = computed(() => project.value?.sshConfigs ?? [])
const canSave = computed(() => !!(form.value.host && form.value.user && form.value.remotePath))

function fromForm(): SshSettings {
  const f = form.value
  return {
    host: f.host,
    port: Number(f.port) || 22,
    user: f.user,
    authMethod: f.authMethod,
    keyPath: f.authMethod === 'key' ? f.keyPath : undefined,
    remotePath: f.remotePath,
    remotePhpPath: f.remotePhpPath || 'php',
    label: f.label || undefined,
    environment: f.environment
  }
}

function envBadge(env?: SshEnvironment): string {
  switch (env) {
    case 'production':
      return 'theme-err-soft theme-err'
    case 'testing':
      return 'theme-info-soft theme-info'
    case 'development':
      return 'theme-ok-soft theme-text-primary'
    default:
      return 'theme-warn-soft theme-text-primary'
  }
}

function startAdd(): void {
  editingId.value = null
  form.value = blank()
  testResult.value = null
  opened = JSON.stringify(form.value)
  view.value = 'edit'
}
function startEdit(c: SshConfig): void {
  editingId.value = c.id
  form.value = {
    label: c.label || '',
    environment: c.environment || 'staging',
    host: c.host || '',
    port: c.port || 22,
    user: c.user || '',
    authMethod: c.authMethod || 'agent',
    keyPath: c.keyPath || '',
    remotePath: c.remotePath || '',
    remotePhpPath: c.remotePhpPath || 'php'
  }
  opened = JSON.stringify(form.value)
  testResult.value = null
  view.value = 'edit'
}
function backToList(): void {
  view.value = 'list'
  testResult.value = null
}

async function write(next: SshConfig[]): Promise<boolean> {
  const p = project.value
  if (!p) return false
  const plain = next.map((c) => JSON.parse(JSON.stringify(c)) as SshConfig)
  try {
    await window.electronAPI.updateProjectSshConfigs(p.id, plain.length ? plain : undefined)
    p.sshConfigs = plain.length ? plain : undefined
    return true
  } catch (e) {
    notify({
      kind: 'error',
      scope: 'preferences',
      message: `Not saved: ${e instanceof Error ? e.message : String(e)}`
    })
    return false
  }
}

async function save(): Promise<void> {
  if (!canSave.value) return
  saving.value = true
  const config: SshConfig = { id: editingId.value ?? crypto.randomUUID(), ...fromForm() }
  const next = configs.value.map((c) => ({ ...c }))
  const at = next.findIndex((c) => c.id === config.id)
  if (at >= 0) next[at] = config
  else next.push(config)
  const ok = await write(next)
  saving.value = false
  if (ok) view.value = 'list'
}

async function remove(c: SshConfig): Promise<void> {
  const ok = await confirm.ask({
    title: 'Delete server',
    message: `Delete ${c.label || c.host}? Runs on it stop being available for this project.`,
    confirmLabel: 'Delete',
    destructive: true
  })
  if (ok) await write(configs.value.filter((x) => x.id !== c.id))
}

function importHost(e: Event): void {
  const select = e.target as HTMLSelectElement
  const host = sshHosts.value.find((h) => h.name === select.value)
  select.value = ''
  if (!host) return
  form.value.host = host.name
  if (host.user) form.value.user = host.user
  if (host.port) form.value.port = host.port
  if (host.identityFile) {
    form.value.authMethod = 'key'
    form.value.keyPath = host.identityFile
  }
  if (!form.value.label) form.value.label = host.name
  testResult.value = null
}

async function browseKey(): Promise<void> {
  const path = await window.electronAPI.selectFile({
    title: 'Select SSH key file',
    showHiddenFiles: true
  })
  if (path) form.value.keyPath = path
}

async function test(): Promise<void> {
  if (!canSave.value) return
  testing.value = true
  testResult.value = null
  try {
    testResult.value = await window.electronAPI.testSshConnection(fromForm())
  } catch (e) {
    testResult.value = {
      connected: false,
      artisanFound: false,
      error: e instanceof Error ? e.message : String(e)
    }
  } finally {
    testing.value = false
  }
}

// The dialog asks these before ⎋, Done, × or another page takes the form away
defineExpose({
  editing: () => view.value === 'edit',
  changed: () => view.value === 'edit' && JSON.stringify(form.value) !== opened,
  back: backToList
})

onMounted(async () => {
  try {
    sshHosts.value = await window.electronAPI.getSshConfigHosts()
  } catch {
    sshHosts.value = []
  }
})

const input =
  'h-[26px] w-full rounded-[5px] border theme-edge px-2 text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus'
const label = 'mb-1 block text-[11px] theme-text-muted'
</script>

<template>
  <div data-pref="remotes">
    <template v-if="view === 'list'">
      <div class="flex items-center justify-between">
        <PrefSection title="Servers" />
        <button
          type="button"
          data-test="remote-add"
          class="flex h-[26px] items-center gap-1 rounded-[5px] border theme-border px-2.5 text-xs theme-text-primary hover:theme-bg-hover"
          @click="startAdd"
        >
          <Plus class="h-3.5 w-3.5" /> Add server
        </button>
      </div>
      <div v-if="configs.length === 0" class="flex flex-col items-center py-10 text-center">
        <Globe class="mb-2 h-7 w-7 opacity-50 theme-text-muted" />
        <p class="m-0 text-[12.5px] theme-text-muted">No remote servers</p>
        <p class="m-0 mt-1 text-[11px] theme-text-muted">
          Add one to run Tinker on production or staging over SSH
        </p>
      </div>
      <div
        v-for="c in configs"
        v-else
        :key="c.id"
        class="group flex items-center gap-2 border-b border-[color-mix(in_srgb,var(--border-color)_60%,transparent)] py-2"
      >
        <span
          class="flex-none rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase"
          :class="envBadge(c.environment)"
          >{{ (c.environment || 'staging').slice(0, 4) }}</span
        >
        <div class="min-w-0 flex-1">
          <div class="truncate text-[12.5px] theme-text-primary">
            {{ c.label || c.host || 'Unnamed' }}
          </div>
          <div class="truncate font-mono text-[11px] theme-text-muted">
            {{ c.user }}@{{ c.host }}:{{ c.port || 22 }}
          </div>
        </div>
        <button
          type="button"
          data-test="remote-edit"
          :aria-label="`Edit ${c.label || c.host}`"
          class="rounded p-1.5 theme-text-muted opacity-0 group-hover:opacity-100 focus:opacity-100 hover:theme-bg-hover hover:theme-text-primary"
          @click="startEdit(c)"
        >
          <Pencil class="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          data-test="remote-delete"
          :aria-label="`Delete ${c.label || c.host}`"
          class="rounded p-1.5 text-error opacity-0 group-hover:opacity-100 focus:opacity-100 hover:theme-err-soft"
          @click="remove(c)"
        >
          <Trash2 class="h-3.5 w-3.5" />
        </button>
      </div>
    </template>

    <template v-else>
      <button
        type="button"
        class="mb-2 flex items-center gap-1 text-[11px] theme-text-muted hover:theme-text-primary"
        @click="backToList"
      >
        <ArrowLeft class="h-3.5 w-3.5" /> {{ editingId ? 'Edit server' : 'Add server' }}
      </button>
      <div class="space-y-3">
        <div v-if="sshHosts.length > 0">
          <label :class="label">Import from SSH config</label>
          <select :class="input" aria-label="Import from SSH config" @change="importHost">
            <option value="">Pick a host from ~/.ssh/config…</option>
            <option v-for="h in sshHosts" :key="h.name" :value="h.name">
              {{ h.name }}{{ h.hostname ? ` (${h.hostname})` : ''
              }}{{ h.user ? ` – ${h.user}` : '' }}
            </option>
          </select>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label :class="label">Label</label>
            <input v-model="form.label" :class="input" aria-label="Label" placeholder="My server" />
          </div>
          <div>
            <label :class="label">Environment</label>
            <select v-model="form.environment" :class="input" aria-label="Environment">
              <option value="production">Production</option>
              <option value="staging">Staging</option>
              <option value="testing">Testing</option>
              <option value="development">Development</option>
            </select>
          </div>
        </div>
        <div class="grid grid-cols-3 gap-3">
          <div class="col-span-2">
            <label :class="label">Host</label>
            <input
              v-model="form.host"
              :class="[input, 'font-mono']"
              aria-label="Host"
              placeholder="192.168.1.100 or ssh-alias"
              spellcheck="false"
            />
          </div>
          <div>
            <label :class="label">Port</label>
            <input
              v-model.number="form.port"
              type="number"
              :class="[input, 'font-mono']"
              aria-label="Port"
              placeholder="22"
            />
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label :class="label">Username</label>
            <input
              v-model="form.user"
              :class="[input, 'font-mono']"
              aria-label="Username"
              placeholder="deploy"
              spellcheck="false"
            />
          </div>
          <div>
            <label :class="label">Authentication</label>
            <select v-model="form.authMethod" :class="input" aria-label="Authentication">
              <option value="agent">SSH agent (recommended)</option>
              <option value="key">Key file</option>
            </select>
          </div>
        </div>
        <div v-if="form.authMethod === 'key'">
          <label :class="label">Key file</label>
          <div class="flex gap-2">
            <input
              v-model="form.keyPath"
              :class="[input, 'font-mono']"
              aria-label="Key file"
              placeholder="~/.ssh/id_ed25519"
            />
            <button
              type="button"
              class="h-[26px] flex-none rounded-[5px] border theme-border px-2.5 text-xs theme-text-primary hover:theme-bg-hover"
              @click="browseKey"
            >
              Browse
            </button>
          </div>
        </div>
        <div>
          <label :class="label">Remote project path</label>
          <input
            v-model="form.remotePath"
            :class="[input, 'font-mono']"
            aria-label="Remote project path"
            placeholder="/var/www/myapp/current"
            spellcheck="false"
          />
          <p class="m-0 mt-1 text-[11px] theme-text-muted">
            For Envoyer or Deployer, use the <code class="font-mono">current</code> symlink
          </p>
        </div>
        <div>
          <label :class="label">PHP path on the server</label>
          <input
            v-model="form.remotePhpPath"
            :class="[input, 'font-mono']"
            aria-label="PHP path on the server"
            placeholder="php"
          />
        </div>

        <p
          v-if="testResult"
          data-test="remote-test-result"
          class="m-0 flex items-start gap-1.5 text-[11px]"
          :class="testResult.connected && testResult.artisanFound ? 'text-success' : 'text-error'"
        >
          <Check
            v-if="testResult.connected && testResult.artisanFound"
            class="mt-px h-3.5 w-3.5 flex-none"
          />
          <AlertCircle v-else class="mt-px h-3.5 w-3.5 flex-none" />
          <span v-if="testResult.connected && testResult.artisanFound">
            Connected: PHP {{ testResult.phpVersion || 'unknown' }}, Laravel
            {{ testResult.laravelVersion || 'unknown' }}
          </span>
          <span v-else-if="testResult.connected">
            Connected, but no artisan at {{ form.remotePath }}
          </span>
          <span v-else>{{ testResult.error }}</span>
        </p>

        <div class="flex items-center justify-between pt-1">
          <button
            type="button"
            data-test="remote-test"
            class="flex h-[26px] items-center gap-1.5 rounded-[5px] border theme-border px-2.5 text-xs theme-text-primary hover:theme-bg-hover disabled:opacity-50"
            :disabled="testing || !canSave"
            @click="test"
          >
            <Loader2 v-if="testing" class="h-3.5 w-3.5 animate-spin" />
            {{ testing ? 'Testing…' : 'Test connection' }}
          </button>
          <div class="flex gap-2">
            <button
              type="button"
              class="h-[26px] rounded-[5px] px-3 text-xs theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
              @click="backToList"
            >
              Cancel
            </button>
            <button
              type="button"
              data-test="remote-save"
              class="h-[26px] rounded-[5px] px-3 text-xs font-medium theme-accent-bg disabled:opacity-50"
              style="color: var(--accent-text)"
              :disabled="saving || !canSave"
              @click="save"
            >
              {{ editingId ? 'Update' : 'Add' }}
            </button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
