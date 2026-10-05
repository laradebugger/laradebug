<script setup lang="ts">
import { Laptop, Sailboat, Layers } from 'lucide-vue-next'
import type { ExecutionMode } from '@shared/types'

// Where a project's PHP runs, as an icon: the Docker whale is the app's own file icon
defineProps<{ mode: ExecutionMode; size?: number }>()
// Served from renderer/public; a string so the bundler leaves it alone
const DOCKER_ICON = './icons/files/docker.svg'
const TITLE: Record<ExecutionMode, string> = {
  local: 'Local',
  sail: 'Sail',
  'docker-compose': 'Docker Compose',
  docker: 'Docker'
}
</script>

<template>
  <span
    data-test="mode-icon"
    :data-mode="mode"
    :title="TITLE[mode]"
    class="inline-flex flex-none items-center justify-center theme-text-muted"
  >
    <img
      v-if="mode === 'docker'"
      :src="DOCKER_ICON"
      alt=""
      :style="{ width: `${size ?? 12}px`, height: `${size ?? 12}px` }"
    />
    <Sailboat v-else-if="mode === 'sail'" :size="size ?? 12" />
    <Layers v-else-if="mode === 'docker-compose'" :size="size ?? 12" />
    <Laptop v-else :size="size ?? 12" />
  </span>
</template>
