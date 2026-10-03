<script setup lang="ts">
import { computed } from 'vue'
import { Terminal, Play, XCircle, FileCode, Globe, Wrench, Check } from 'lucide-vue-next'
import type { ToolRequest } from '@shared/types'

const props = defineProps<{ request: ToolRequest; busy: boolean }>()
const emit = defineEmits<{
  run: [id: string]
  allow: [id: string, always: boolean]
  deny: [id: string]
}>()

const input = computed(() => props.request.input)
const str = (key: string): string =>
  typeof input.value[key] === 'string' ? (input.value[key] as string) : ''

const icon = computed(() => {
  switch (props.request.toolName) {
    case 'execute_tinker':
    case 'Bash':
      return Terminal
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit':
      return FileCode
    case 'WebFetch':
    case 'WebSearch':
      return Globe
    default:
      return Wrench
  }
})

const edits = computed(() => {
  if (props.request.toolName === 'MultiEdit' && Array.isArray(input.value.edits)) {
    return input.value.edits as Array<{ old_string: string; new_string: string }>
  }
  if (props.request.toolName === 'Edit') {
    return [{ old_string: str('old_string'), new_string: str('new_string') }]
  }
  return []
})
const preview = computed(() => str('content').split('\n').slice(0, 40).join('\n'))
const other = computed(() => JSON.stringify(input.value, null, 2))
const isFetch = computed(
  () => props.request.toolName === 'WebFetch' || props.request.toolName === 'WebSearch'
)
</script>

<template>
  <div class="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10">
    <div class="flex items-center gap-2 mb-2">
      <component :is="icon" class="w-4 h-4 text-amber-500" />
      <span class="text-sm font-medium text-amber-400">{{ request.description }}</span>
    </div>

    <!-- What the AI wants to do -->
    <pre
      v-if="request.kind === 'run'"
      class="text-xs p-2 rounded theme-bg-primary border theme-border overflow-x-auto mb-3"
    ><code class="text-amber-300">{{ str('code') }}</code></pre>
    <template v-else-if="request.toolName === 'Bash'">
      <p v-if="str('description')" class="text-xs theme-text-muted mb-1">
        {{ str('description') }}
      </p>
      <pre
        class="text-xs p-2 rounded theme-bg-primary border theme-border overflow-x-auto mb-3"
      ><code>{{ str('command') }}</code></pre>
    </template>
    <template v-else-if="edits.length">
      <div v-for="(edit, i) in edits" :key="i" class="mb-3 text-xs font-mono">
        <pre
          data-test="old"
          class="p-2 rounded-t bg-red-500/10 text-red-300 whitespace-pre-wrap break-words"
          >{{ edit.old_string }}</pre
        >
        <pre
          data-test="new"
          class="p-2 rounded-b bg-emerald-500/10 text-emerald-300 whitespace-pre-wrap break-words"
          >{{ edit.new_string }}</pre
        >
      </div>
    </template>
    <pre
      v-else-if="request.toolName === 'Write'"
      class="text-xs p-2 rounded theme-bg-primary border theme-border overflow-auto mb-3 max-h-64"
    ><code>{{ preview }}</code></pre>
    <p v-else-if="isFetch" class="text-xs font-mono theme-text-secondary mb-3 break-all">
      {{ str('url') || str('query') }}
    </p>
    <pre
      v-else
      class="text-xs p-2 rounded theme-bg-primary border theme-border overflow-x-auto mb-3"
    ><code>{{ other }}</code></pre>

    <div class="flex flex-wrap items-center gap-2">
      <button
        v-if="request.kind === 'run'"
        data-test="run"
        :disabled="busy"
        class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-50"
        @click="emit('run', request.id)"
      >
        <Play class="w-3 h-3" />
        Run code
      </button>
      <button
        v-else
        data-test="allow"
        :disabled="busy"
        class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-50"
        @click="emit('allow', request.id, false)"
      >
        <Check class="w-3 h-3" />
        Allow
      </button>
      <button
        v-if="request.kind === 'permission' && request.canAlwaysAllow"
        data-test="always"
        :disabled="busy"
        class="px-3 py-1.5 text-xs font-medium rounded theme-bg-tertiary hover:theme-bg-hover theme-text-primary border theme-border transition-colors disabled:opacity-50"
        @click="emit('allow', request.id, true)"
      >
        Always allow this session
      </button>
      <button
        data-test="deny"
        :disabled="busy"
        class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded theme-bg-tertiary hover:bg-red-500/20 theme-text-muted hover:text-red-400 border theme-border transition-colors disabled:opacity-50"
        @click="emit('deny', request.id)"
      >
        <XCircle class="w-3 h-3" />
        Deny
      </button>
    </div>
  </div>
</template>
