<script setup lang="ts">
import { computed } from 'vue'
import { GitBranch, Code, Globe, Check, X } from 'lucide-vue-next'
import { relativeTime } from '../../utils/relativeTime'
import ProjectAvatar from './ProjectAvatar.vue'
import ModeIcon from './ModeIcon.vue'
import type { Project } from '@shared/types'
import type { ProjectDetail } from '../../composables/useProjectDetail'

// One project at a glance: the welcome page's detail, and the project menu's hover preview
const props = defineProps<{
  project: Project
  detail: ProjectDetail
  icon?: string | null
  compact?: boolean
}>()

const MODE_LABEL: Record<string, string> = {
  local: 'Local',
  sail: 'Sail',
  'docker-compose': 'Compose',
  docker: 'Docker'
}
const ENV_COLOR: Record<string, string> = {
  // ok and warn text on their own fill fails AA in light: those read in the primary text colour
  production: 'theme-err theme-err-soft',
  staging: 'theme-text-primary theme-warn-soft',
  testing: 'theme-info theme-info-soft',
  development: 'theme-text-primary theme-ok-soft'
}
const envClass = (env?: string) => ENV_COLOR[env ?? 'staging'] ?? ENV_COLOR.staging
const mode = computed(() => props.project.docker?.executionMode ?? 'local')
const versions = computed(() => {
  const p = props.project
  if (!p.laravelVersion && !p.phpVersion) return '—'
  return [p.laravelVersion, p.phpVersion ? `PHP ${p.phpVersion}` : ''].filter(Boolean).join(' · ')
})
const firstLine = (code: string) => code.split('\n').find((l) => l.trim()) ?? ''
const TILE = 'rounded-md border theme-border p-2.5 text-center'
const TILE_HEAD =
  'flex items-center justify-center gap-1.5 text-[10px] uppercase tracking-[.1em] theme-text-muted'
</script>

<template>
  <div
    data-test="project-preview"
    class="flex min-w-0 flex-col"
    :class="compact ? 'gap-3' : 'gap-5'"
  >
    <div class="flex items-center gap-3">
      <ProjectAvatar
        data-test="preview-avatar"
        :name="project.name"
        :src="icon ?? detail.icon"
        :size="compact ? 28 : 36"
        active
      />
      <div class="min-w-0">
        <div
          data-test="preview-name"
          class="truncate font-semibold theme-text-primary"
          :class="compact ? 'text-[13px]' : 'text-xl'"
        >
          {{ project.name }}
        </div>
        <div class="mt-0.5 truncate font-mono text-[11px] theme-text-muted">
          {{ project.path }}
        </div>
        <div v-if="!detail.exists" class="mt-1 text-[11px] text-error">folder not found</div>
      </div>
      <div class="ml-auto flex-none"><slot name="action" /></div>
    </div>

    <div class="grid gap-2" :class="compact ? 'grid-cols-2' : 'grid-cols-4'">
      <div data-test="tile-runs-on" :class="TILE">
        <div :class="TILE_HEAD"><ModeIcon :mode="mode" :size="11" />Runs on</div>
        <div class="mt-1.5 text-xs theme-text-primary">{{ MODE_LABEL[mode] }}</div>
      </div>
      <div data-test="tile-branch" :class="TILE">
        <div :class="TILE_HEAD"><GitBranch :size="11" />Branch</div>
        <div class="mt-1.5 truncate font-mono text-xs theme-text-primary">
          {{ detail.branch === undefined ? '…' : (detail.branch ?? '—') }}
        </div>
      </div>
      <div data-test="tile-versions" :class="TILE">
        <div :class="TILE_HEAD"><Code :size="11" />Laravel · PHP</div>
        <div class="mt-1.5 truncate font-mono text-xs theme-text-primary">{{ versions }}</div>
      </div>
      <div data-test="tile-remotes" :class="TILE">
        <div :class="TILE_HEAD"><Globe :size="11" />Remotes</div>
        <div class="mt-1.5 flex flex-wrap justify-center gap-1 text-xs">
          <span
            v-for="r in project.sshConfigs ?? []"
            :key="r.id"
            class="rounded px-1 text-[9px] font-bold uppercase tracking-[.06em]"
            :class="envClass(r.environment)"
            >{{ (r.environment || 'staging').slice(0, 4) }}</span
          >
          <span v-if="!project.sshConfigs?.length" class="theme-text-muted">none</span>
        </div>
      </div>
    </div>

    <div>
      <div class="mb-2 text-[10px] uppercase tracking-[.1em] theme-text-muted">Last runs</div>
      <div class="overflow-hidden rounded-md border theme-border">
        <div
          v-for="r in detail.runs"
          :key="r.id"
          data-test="last-run"
          class="flex items-center gap-2.5 border-b theme-border px-3 py-2 last:border-b-0"
        >
          <X
            v-if="r.summary?.status === 'error'"
            data-test="run-error"
            :size="12"
            class="flex-none text-error"
          />
          <Check v-else data-test="run-ok" :size="12" class="flex-none theme-text-muted" />
          <span
            class="min-w-0 flex-1 truncate font-mono text-[11.5px]"
            :class="r.summary?.status === 'error' ? 'text-error' : 'theme-text-secondary'"
            >{{ firstLine(r.code) }}</span
          >
          <span class="flex-none text-[10.5px] theme-text-muted">{{
            relativeTime(r.timestamp)
          }}</span>
        </div>
        <div v-if="detail.runs.length === 0" class="px-3 py-2 text-[11.5px] theme-text-muted">
          No runs yet
        </div>
      </div>
    </div>

    <slot name="footer" />
  </div>
</template>
