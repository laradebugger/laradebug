<script setup lang="ts">
import { computed, onMounted, ref, watch, type Component } from 'vue'
import { Check, AlertCircle, Loader2, Laptop, Sailboat, Layers, Container } from 'lucide-vue-next'
import type {
  DockerDetectionResult,
  DetectedPhp,
  DockerSettings,
  ExecutionMode
} from '@shared/types'
import PrefRow from '../parts/PrefRow.vue'
import PrefSection from '../parts/PrefSection.vue'
import PrefText from '../parts/PrefText.vue'
import { useProjectPrefSave } from './usePrefSave'
import { useSettingsStore } from '../../../stores/settingsStore'

// Environment: where the open project's PHP runs. Every field saves on its own, as a patch
const { project, saveDocker } = useProjectPrefSave()
const docker = computed<DockerSettings>(() => project.value?.docker ?? { executionMode: 'local' })
const mode = computed(() => docker.value.executionMode)

const CUSTOM = '__custom__'
const detection = ref<DockerDetectionResult | null>(null)
const phpVersions = ref<DetectedPhp[]>([])
const discovering = ref(false)
const phpChoice = ref('')
const testing = ref(false)
const testResult = ref<{
  success: boolean
  phpVersion?: string
  laravelVersion?: string
  error?: string
} | null>(null)

interface ModeCard {
  id: ExecutionMode
  label: string
  icon: Component
  img?: string
  hint: string
}
const modes = computed<ModeCard[]>(() => {
  const list: ModeCard[] = [
    { id: 'local', label: 'Local', icon: Laptop, hint: 'This machine, with your local PHP' }
  ]
  if (detection.value?.hasSail || mode.value === 'sail') {
    list.push({
      id: 'sail',
      label: 'Sail',
      icon: Sailboat,
      hint: 'Inside the Laravel Sail container'
    })
  }
  if (detection.value?.hasDockerCompose || mode.value === 'docker-compose') {
    list.push({ id: 'docker-compose', label: 'Compose', icon: Layers, hint: 'docker compose exec' })
  }
  list.push({
    id: 'docker',
    label: 'Docker',
    icon: Container,
    img: './icons/files/docker.svg',
    hint: 'A container you name'
  })
  return list
})
const services = computed(() => detection.value?.services ?? [])
const defaultPhpLabel = computed(() => {
  const def = phpVersions.value.find((p) => p.isDefault)
  return def ? `PHP ${def.version}` : 'auto-detected'
})

function pickMode(id: ExecutionMode): Promise<void> {
  if (id === mode.value) return Promise.resolve()
  const patch: Partial<DockerSettings> = { executionMode: id }
  const d = detection.value
  if (id === 'sail' && !docker.value.composeService && d?.sailServiceName) {
    patch.composeService = d.sailServiceName
  }
  if (id === 'docker-compose') {
    if (!docker.value.composePath && d?.dockerComposeFiles[0]) {
      patch.composePath = d.dockerComposeFiles[0]
    }
    if (!docker.value.composeService && d?.defaultService) patch.composeService = d.defaultService
  }
  return saveDocker(patch)
}

// A field left empty, or at its default, is removed rather than saved
function field(key: keyof DockerSettings, fallback = '') {
  return (v: string) => {
    const t = v.trim()
    return saveDocker({ [key]: t === '' || t === fallback ? undefined : t })
  }
}
// Overrides set on Database also go into the container, where 127.0.0.1 is the container itself
const settingsStore = useSettingsStore()
const inContainer = computed(() => mode.value === 'docker' || mode.value === 'docker-compose')
const dbNote = computed(() => {
  const { dbHost, dbPort } = docker.value
  if (!inContainer.value || (!dbHost && !dbPort)) return null
  return {
    target: `${dbHost ?? '.env host'}:${dbPort ?? '.env port'}`,
    loopback: !!dbHost && /^(127\.0\.0\.1|localhost|::1)$/i.test(dbHost)
  }
})
const missingContainer = computed(() =>
  mode.value === 'docker' && !docker.value.containerName
    ? 'A container name is needed in Docker mode'
    : null
)
const requireContainer = (v: string): string | null =>
  v.trim() === '' ? 'A container name is needed in Docker mode' : null

function onPhpChoice(e: Event): void {
  const value = (e.target as HTMLSelectElement).value
  phpChoice.value = value
  if (value !== CUSTOM) void saveDocker({ localPhpPath: value || undefined })
}

async function testConnection(): Promise<void> {
  if (!project.value) return
  testing.value = true
  testResult.value = null
  try {
    testResult.value = await window.electronAPI.testDockerConnection(
      project.value.path,
      JSON.parse(JSON.stringify(docker.value)) as DockerSettings
    )
  } catch (err) {
    testResult.value = { success: false, error: err instanceof Error ? err.message : String(err) }
  } finally {
    testing.value = false
  }
}
watch(docker, () => (testResult.value = null), { deep: true })

onMounted(async () => {
  if (!project.value) return
  const saved = docker.value.localPhpPath ?? ''
  discovering.value = true
  const [found, php] = await Promise.allSettled([
    window.electronAPI.detectDocker(project.value.path),
    window.electronAPI.discoverPhpVersions()
  ])
  if (found.status === 'fulfilled') detection.value = found.value
  phpVersions.value = php.status === 'fulfilled' ? php.value : []
  discovering.value = false
  phpChoice.value = !saved ? '' : phpVersions.value.some((v) => v.path === saved) ? saved : CUSTOM
})

async function reset(): Promise<void> {
  phpChoice.value = ''
  await saveDocker({
    executionMode: 'local',
    composePath: undefined,
    composeService: undefined,
    containerName: undefined,
    phpPath: undefined,
    workDir: undefined,
    localPhpPath: undefined
  })
}
defineExpose({ reset })
</script>

<template>
  <div>
    <PrefSection title="Run Tinker with" />
    <div class="grid grid-cols-4 gap-2 py-2" data-pref="executionMode">
      <button
        v-for="m in modes"
        :key="m.id"
        type="button"
        :data-test="`mode-${m.id}`"
        :aria-pressed="mode === m.id"
        class="flex flex-col gap-1 rounded-md border p-2.5 text-left transition-colors"
        :class="
          mode === m.id
            ? 'border-[var(--accent-color)] theme-bg-tertiary'
            : 'theme-border hover:theme-bg-hover'
        "
        @click="pickMode(m.id)"
      >
        <span class="flex items-center gap-1.5 text-[12.5px] theme-text-primary">
          <img v-if="m.img" :src="m.img" alt="" class="h-3.5 w-3.5" />
          <component :is="m.icon" v-else class="h-3.5 w-3.5" />
          {{ m.label }}
        </span>
        <span class="text-[11px] leading-snug theme-text-muted">{{ m.hint }}</span>
      </button>
    </div>

    <template v-if="mode === 'local'">
      <PrefSection title="Local PHP" />
      <PrefRow
        title="PHP version"
        description="Found in Herd, Homebrew, MAMP and your PATH"
        pref-key="localPhpPath"
      >
        <select
          aria-label="PHP version"
          :value="phpChoice"
          :disabled="discovering"
          class="h-[26px] w-56 rounded-[5px] border theme-edge px-1.5 text-xs theme-bg-primary theme-text-primary disabled:opacity-50 focus:theme-edge-focus"
          @change="onPhpChoice"
        >
          <option value="">System default ({{ defaultPhpLabel }})</option>
          <option v-for="php in phpVersions" :key="php.path" :value="php.path">
            {{ php.label }}{{ php.isDefault ? ' (default)' : '' }}
          </option>
          <option :value="CUSTOM">Custom path…</option>
        </select>
      </PrefRow>
      <PrefRow v-if="phpChoice === CUSTOM" title="PHP path" pref-key="localPhpPath.custom">
        <PrefText
          :model-value="docker.localPhpPath ?? ''"
          label="Custom PHP path"
          placeholder="/path/to/php"
          mono
          wide
          @commit="field('localPhpPath')($event)"
        />
      </PrefRow>
    </template>

    <template v-else-if="mode === 'docker-compose'">
      <PrefSection title="Docker Compose" />
      <PrefRow v-if="services.length > 1" title="Service" pref-key="composeService">
        <select
          aria-label="Service"
          :value="docker.composeService ?? ''"
          class="h-[26px] w-48 rounded-[5px] border theme-edge px-1.5 text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus"
          @change="saveDocker({ composeService: ($event.target as HTMLSelectElement).value })"
        >
          <option v-for="s in services" :key="s" :value="s">{{ s }}</option>
        </select>
      </PrefRow>
      <PrefRow title="Compose file" pref-key="composePath">
        <PrefText
          :model-value="docker.composePath ?? ''"
          label="Compose file"
          placeholder="docker-compose.yml"
          mono
          @commit="field('composePath')($event)"
        />
      </PrefRow>
    </template>

    <template v-else-if="mode === 'docker'">
      <PrefSection title="Docker" />
      <PrefRow
        title="Container"
        description="Its name or id"
        pref-key="containerName"
        :error="missingContainer"
      >
        <PrefText
          :model-value="docker.containerName ?? ''"
          label="Container name"
          placeholder="my-laravel-container"
          mono
          :validate="requireContainer"
          @commit="field('containerName')($event)"
        />
      </PrefRow>
    </template>

    <template v-if="mode === 'docker' || mode === 'docker-compose'">
      <PrefRow title="PHP path" description="Inside the container" pref-key="phpPath">
        <PrefText
          :model-value="docker.phpPath ?? ''"
          label="PHP path"
          placeholder="php"
          mono
          @commit="field('phpPath', 'php')($event)"
        />
      </PrefRow>
      <PrefRow title="Working directory" description="Inside the container" pref-key="workDir">
        <PrefText
          :model-value="docker.workDir ?? ''"
          label="Working directory"
          placeholder="/var/www/html"
          mono
          @commit="field('workDir', '/var/www/html')($event)"
        />
      </PrefRow>
    </template>

    <p
      v-if="dbNote"
      data-test="env-db-note"
      class="m-0 mt-2 rounded-[5px] border px-2.5 py-2 text-[11px]"
      :class="
        dbNote.loopback
          ? 'border-[var(--warning-color)] text-warning'
          : 'theme-border theme-text-secondary'
      "
    >
      Database overrides apply inside the container too:
      <span class="font-mono">{{ dbNote.target }}</span
      >.
      <template v-if="dbNote.loopback">
        Inside the container that address is the container itself; use host.docker.internal or the
        database service's name.
      </template>
      <button
        type="button"
        class="ml-1 underline hover:theme-text-primary"
        @click="settingsStore.page = 'database'"
      >
        Edit on Database
      </button>
    </p>

    <PrefRow
      title="Test connection"
      description="Runs PHP the way Tinker will"
      pref-key="testDocker"
    >
      <button
        type="button"
        data-test="env-test"
        class="flex h-[26px] items-center gap-1.5 rounded-[5px] border theme-border px-2.5 text-xs theme-text-primary hover:theme-bg-hover disabled:opacity-50"
        :disabled="testing"
        @click="testConnection"
      >
        <Loader2 v-if="testing" class="h-3.5 w-3.5 animate-spin" />
        {{ testing ? 'Testing…' : 'Test' }}
      </button>
      <template #below>
        <p
          v-if="testResult"
          data-test="env-test-result"
          class="m-0 mt-1.5 flex items-start gap-1.5 text-[11px]"
          :class="testResult.success ? 'text-success' : 'text-error'"
        >
          <Check v-if="testResult.success" class="mt-px h-3.5 w-3.5 flex-none" />
          <AlertCircle v-else class="mt-px h-3.5 w-3.5 flex-none" />
          <span v-if="testResult.success">
            Connected: PHP {{ testResult.phpVersion }}, Laravel {{ testResult.laravelVersion }}
          </span>
          <span v-else>{{ testResult.error }}</span>
        </p>
      </template>
    </PrefRow>
  </div>
</template>
