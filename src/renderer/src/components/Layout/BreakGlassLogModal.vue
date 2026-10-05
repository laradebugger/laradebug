<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Copy } from 'lucide-vue-next'
import type { BreakGlassEntry } from '@shared/types'
import BaseModal from '../UI/BaseModal.vue'
import { notify } from '../../stores/noticeStore'

// What ran during break glass on this project, newest first; Copy as Markdown for the postmortem
const props = defineProps<{ open: boolean; projectPath: string }>()
const emit = defineEmits<{ close: [] }>()

const entries = ref<BreakGlassEntry[]>([])
onMounted(async () => {
  entries.value = await window.electronAPI.breakGlassLog(props.projectPath)
})

const time = (e: BreakGlassEntry) => new Date(e.at).toLocaleString()
const what = (e: BreakGlassEntry) =>
  e.sql ?? e.path ?? (e.until ? `until ${new Date(e.until).toLocaleTimeString()}` : '')
const rows = (e: BreakGlassEntry) =>
  e.affected === undefined || e.affected === null ? '' : String(e.affected)
const result = (e: BreakGlassEntry) =>
  e.ok === undefined ? '' : e.ok ? 'ok' : (e.error ?? 'failed')

async function copy(): Promise<void> {
  const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')
  const md = [
    '| Time | Kind | What | Rows | Result |',
    '|---|---|---|---|---|',
    ...entries.value.map(
      (e) => `| ${cell(time(e))} | ${e.kind} | ${cell(what(e))} | ${rows(e)} | ${cell(result(e))} |`
    )
  ].join('\n')
  await navigator.clipboard.writeText(md)
  notify({ kind: 'success', message: 'Copied' })
}
</script>

<template>
  <BaseModal :open="open" title="Break glass log" size="lg" @close="emit('close')">
    <div data-test="bg-log-modal" class="flex h-full min-h-0 flex-col text-xs">
      <div class="flex items-center gap-2 border-b theme-border px-4 py-2">
        <span class="theme-text-muted">{{ entries.length }} entries, newest first</span>
        <button
          data-test="bg-copy"
          type="button"
          class="ml-auto flex h-6 items-center gap-1.5 rounded border theme-border px-2.5 theme-text-secondary hover:theme-text-primary"
          @click="copy"
        >
          <Copy class="h-3 w-3" /> Copy as Markdown
        </button>
      </div>
      <div class="min-h-0 flex-1 overflow-auto">
        <p v-if="!entries.length" class="p-4 theme-text-muted">Nothing logged for this project.</p>
        <table v-else class="w-full border-collapse font-mono text-[11px]">
          <tbody>
            <tr
              v-for="(e, i) in entries"
              :key="e.at + i"
              data-test="bg-log-row"
              class="border-b theme-border align-top"
            >
              <td class="whitespace-nowrap px-4 py-1.5 theme-text-muted">{{ time(e) }}</td>
              <td class="px-2 py-1.5 theme-text-secondary">{{ e.kind }}</td>
              <td class="break-all px-2 py-1.5 theme-text-primary">{{ what(e) }}</td>
              <td class="px-2 py-1.5 theme-text-muted">{{ rows(e) }}</td>
              <td class="px-4 py-1.5" :class="e.ok === false ? 'text-error' : 'theme-text-muted'">
                {{ result(e) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </BaseModal>
</template>
