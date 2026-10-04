<script setup lang="ts">
import { computed, watchEffect } from 'vue'
import { ChevronDown, ChevronUp, Maximize2, Minimize2 } from 'lucide-vue-next'
import type { PanelId } from '@shared/types'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useProjectStore } from '../../stores/projectStore'
import { panelState } from './panelState'
import NoticeBar from '../UI/NoticeBar.vue'

// The one header every capture panel has; the panel passes what it knows, the store says how it is shown
const props = withDefaults(
  defineProps<{
    id: PanelId
    title: string
    count: number
    off?: boolean
    emptyHint?: string
    lastLine?: string
    hasContent?: boolean // something to show although count is 0 (Output after a failed or printed run)
  }>(),
  { off: false, emptyHint: '', lastLine: '', hasContent: undefined }
)
const emit = defineEmits<{ toggleCapture: [] }>()

const mosaic = useMosaicStore()
const projectStore = useProjectStore()
const projectId = computed(() => projectStore.activeProjectId ?? '')

const state = computed(() =>
  panelState({
    off: props.off,
    expandedSelf: mosaic.expanded === props.id,
    expandedElsewhere: mosaic.expanded !== null && mosaic.expanded !== props.id,
    count: props.count,
    collapsed: mosaic.layout(projectId.value).collapsed[props.id],
    hasContent: props.hasContent ?? props.count > 0
  })
)
watchEffect(() => mosaic.reportState(props.id, state.value))

const showsBody = computed(() => state.value === 'open')
const showsLine = computed(() => state.value === 'collapsed' || state.value === 'strip')
const isExpanded = computed(() => mosaic.expanded === props.id)

function collapse() {
  mosaic.setCollapsed(projectId.value, props.id, true)
}
function expand() {
  mosaic.setCollapsed(projectId.value, props.id, false)
}
</script>

<template>
  <section class="flex h-full min-h-0 flex-col theme-bg-secondary" :data-state="state">
    <header
      data-test="panel-header"
      class="flex h-[var(--panel-header)] flex-none items-center gap-2 border-b theme-border px-3 theme-bg-primary"
    >
      <span
        class="flex-none text-[10px] font-medium uppercase tracking-[.1em]"
        :class="[
          state === 'off' ? 'line-through theme-text-muted decoration-[var(--border-color)]' : '',
          state === 'empty' ? 'theme-text-muted' : 'theme-text-secondary'
        ]"
        >{{ title }}</span
      >
      <span
        v-if="state !== 'off'"
        class="inline-grid h-4 min-w-4 place-items-center rounded-full px-1.5 font-mono text-[10px] theme-bg-tertiary"
        :class="state === 'empty' ? 'theme-text-muted' : 'theme-text-secondary'"
        >{{ count }}</span
      >
      <span
        v-if="state === 'open'"
        class="flex-none whitespace-nowrap font-mono text-[11px] theme-text-muted"
        ><slot name="extra"
      /></span>

      <span v-if="state === 'off'" class="text-[11px] theme-text-muted">not captured this run</span>
      <span
        v-else-if="showsLine"
        class="min-w-0 flex-1 truncate font-mono text-[11px] theme-text-muted"
        ><slot name="line">{{ lastLine }}</slot></span
      >
      <span v-else-if="state === 'empty'" class="ml-auto text-[11px] theme-text-muted">{{
        emptyHint
      }}</span>

      <span class="ml-auto flex flex-none items-center gap-1">
        <template v-if="state === 'open'">
          <slot name="tools" />
          <button
            data-test="collapse"
            type="button"
            class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
            :disabled="isExpanded"
            aria-label="Collapse"
            title="Collapse"
            @click="collapse"
          >
            <ChevronUp class="h-3 w-3" />
          </button>
          <button
            v-if="isExpanded"
            data-test="restore"
            type="button"
            class="grid h-5 w-5 place-items-center rounded theme-accent theme-bg-tertiary"
            aria-label="Restore size"
            title="Restore size"
            @click="mosaic.restore()"
          >
            <Minimize2 class="h-3 w-3" />
          </button>
          <button
            v-else
            data-test="expand-across"
            type="button"
            class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
            aria-label="Expand across"
            title="Expand across"
            @click="mosaic.expand(id)"
          >
            <Maximize2 class="h-3 w-3" />
          </button>
        </template>
        <button
          v-else-if="state === 'collapsed'"
          data-test="expand"
          type="button"
          class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          aria-label="Expand"
          title="Expand"
          @click="expand"
        >
          <ChevronDown class="h-3 w-3" />
        </button>
        <label
          v-else-if="state === 'off'"
          class="flex cursor-pointer items-center gap-1.5 text-[11px] theme-text-muted"
        >
          <input
            data-test="capture-switch"
            type="checkbox"
            role="switch"
            class="h-3 w-3 accent-[var(--accent-color)]"
            :checked="false"
            @change="emit('toggleCapture')"
          />
          Capture
        </label>
      </span>
    </header>
    <NoticeBar :scope="id" />
    <div v-if="showsBody" class="min-h-0 flex-1 overflow-auto">
      <slot />
    </div>
  </section>
</template>
