<script setup lang="ts">
import { computed } from 'vue'
import { isValidDbHost, isValidDbPort } from '@shared/dbOverrides'
import PrefRow from '../parts/PrefRow.vue'
import PrefSection from '../parts/PrefSection.vue'
import PrefText from '../parts/PrefText.vue'
import { useProjectPrefSave } from './usePrefSave'

// Database: the host and port overrides for the open project; empty means the project's .env
const { project, saveDocker } = useProjectPrefSave()
const docker = computed(() => project.value?.docker)

const validateHost = (v: string): string | null =>
  v.trim() === '' || isValidDbHost(v.trim())
    ? null
    : 'Letters, digits, dots, dashes and colons only'
const validatePort = (v: string): string | null =>
  v.trim() === '' || isValidDbPort(Number(v.trim())) ? null : 'Between 1 and 65535'

function saveHost(v: string): Promise<void> {
  return saveDocker({ dbHost: v.trim() || undefined })
}
function savePort(v: string): Promise<void> {
  return saveDocker({ dbPort: v.trim() === '' ? undefined : Number(v.trim()) })
}

async function reset(): Promise<void> {
  await saveDocker({ dbHost: undefined, dbPort: undefined })
}
defineExpose({ reset })
</script>

<template>
  <div>
    <PrefSection title="Connection overrides" />
    <p class="m-0 py-2 text-[11px] theme-text-muted">
      Used by Tinker runs and the database drawer: on this machine, and inside the container with
      Docker or Docker Compose (not Sail). Leave empty to use the values in the project's
      <code class="font-mono">.env</code>.
    </p>
    <PrefRow
      title="DB host"
      description="For example 127.0.0.1 or host.docker.internal"
      pref-key="dbHost"
    >
      <PrefText
        :model-value="docker?.dbHost ?? ''"
        label="DB host"
        placeholder="from .env"
        mono
        :validate="validateHost"
        @commit="saveHost"
      />
    </PrefRow>
    <PrefRow
      title="DB port"
      description="For a database in Docker on a non-standard port"
      pref-key="dbPort"
    >
      <PrefText
        :model-value="docker?.dbPort ? String(docker.dbPort) : ''"
        label="DB port"
        placeholder="from .env"
        mono
        :validate="validatePort"
        @commit="savePort"
      />
    </PrefRow>
  </div>
</template>
