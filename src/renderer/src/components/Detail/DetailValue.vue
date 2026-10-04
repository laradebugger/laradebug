<script setup lang="ts">
import { ref, computed } from 'vue'
import type { ValueNode } from '@shared/types'
import { DEFAULT_VALUE_CAPTURE } from '@shared/types'
import { useSettingsStore } from '../../stores/settingsStore'
import { defaultView, isRowList, toJson, boundNote, type DetailView } from '../../utils/valueTree'
import { highlightJson, highlightPhp } from '../../utils/highlight'
import ValueTree from './ValueTree.vue'
import ValueTable from './ValueTable.vue'
import ModelView from './ModelView.vue'

// A captured value: Table / Tree / JSON / PHP, or the model view
const props = defineProps<{ node: ValueNode; text: string }>()
const settingsStore = useSettingsStore()
const view = ref<DetailView>(defaultView(props.node))

const views = computed<{ id: DetailView; label: string }[]>(() => [
  ...(props.node.t === 'model' ? [{ id: 'model' as const, label: 'Model' }] : []),
  ...(isRowList(props.node) ? [{ id: 'table' as const, label: 'Table' }] : []),
  { id: 'tree', label: 'Tree' },
  { id: 'json', label: 'JSON' },
  { id: 'php', label: 'PHP' }
])
const json = computed(() => JSON.stringify(toJson(props.node), null, 2))
const jsonHtml = computed(() => highlightJson(json.value))
const phpHtml = computed(() => highlightPhp(props.text))
const bound = computed(() =>
  boundNote(props.node, settingsStore.settings.valueCapture ?? DEFAULT_VALUE_CAPTURE)
)
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="flex h-[30px] flex-none items-center gap-1 border-b theme-border px-3">
      <button
        v-for="v in views"
        :key="v.id"
        :data-test="`view-${v.id}`"
        type="button"
        :aria-pressed="view === v.id"
        class="rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-[.06em]"
        :class="view === v.id ? 'theme-accent-bg' : 'theme-text-muted hover:theme-text-primary'"
        :style="view === v.id ? { color: 'var(--accent-text)' } : {}"
        @click="view = v.id"
      >
        {{ v.label }}
      </button>
    </div>
    <div class="min-h-0 flex-1 overflow-auto">
      <ModelView v-if="view === 'model' && node.t === 'model'" :node="node" />
      <ValueTable v-else-if="view === 'table'" :node="node" />
      <div v-else-if="view === 'tree'" class="p-3"><ValueTree :node="node" :open="true" /></div>
      <pre
        v-else-if="view === 'json'"
        class="m-0 whitespace-pre-wrap break-words p-3 font-mono text-xs theme-text-primary"
        v-html="jsonHtml"
      ></pre>
      <pre
        v-else
        class="m-0 whitespace-pre-wrap break-words p-3 font-mono text-xs theme-text-primary"
        v-html="phpHtml"
      ></pre>
    </div>
    <div
      v-if="bound"
      data-test="bound"
      class="flex h-7 flex-none items-center gap-3 border-t theme-border px-3 text-[11px] theme-text-muted"
    >
      <span>{{ bound }}</span>
      <button
        type="button"
        class="theme-accent hover:underline"
        @click="settingsStore.openModal('debugger')"
      >
        Capture settings…
      </button>
    </div>
  </div>
</template>
