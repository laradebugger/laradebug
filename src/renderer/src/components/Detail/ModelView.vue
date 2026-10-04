<script setup lang="ts">
import { ref } from 'vue'
import { Database, Loader2 } from 'lucide-vue-next'
import type { ValueNode, RelationInfo } from '@shared/types'
import { useProjectStore } from '../../stores/projectStore'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useModalStack } from '../../composables/useModalStack'
import { useTinker } from '../../composables/useTinker'
import { notify } from '../../stores/noticeStore'
import { summary } from '../../utils/valueTree'
import ValueTree from './ValueTree.vue'

type Model = Extract<ValueNode, { t: 'model' }>
const props = defineProps<{ node: Model }>()

const projectStore = useProjectStore()
const databaseStore = useDatabaseStore()
const { pushDetailModal, closeAll } = useModalStack()
const { resolveSshSettings } = useTinker()
const loading = ref<string | null>(null)

const dirtyNames = new Set(props.node.dirty.map((d) => d.name))
const shortClass = props.node.class.slice(props.node.class.lastIndexOf('\\') + 1)
const keyText = props.node.key ? String(props.node.key.value) : String(props.node.id)
const title = `${props.node.class} #${keyText}`

function current(name: string): ValueNode | undefined {
  return props.node.attributes.find((a) => a.n === name)?.v
}

// Loading costs a run: the relation is fetched by key through the runner's result mode
async function load(relation: RelationInfo): Promise<void> {
  const project = projectStore.activeProject
  if (!project || !props.node.key) return
  loading.value = relation.name
  try {
    const result = await window.electronAPI.loadRelation(
      project.path,
      { class: props.node.class, key: props.node.key.value, relation: relation.name },
      resolveSshSettings(project.id)
    )
    if (result === null) {
      notify({
        kind: 'warning',
        scope: 'output',
        message: `${shortClass} #${keyText} no longer exists in ${props.node.table}`
      })
      return
    }
    pushDetailModal(
      'output',
      { content: summary(result), format: 'php-dump', value: result },
      `${shortClass} #${keyText} · ${relation.name}`
    )
  } catch (error) {
    // Electron wraps a rejected handler as "Error invoking remote method '…': Error: <message>"
    const raw = error instanceof Error ? error.message : String(error)
    const message = raw.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '')
    notify({ kind: 'error', scope: 'output', message: `Could not load ${relation.name}: ${message}` })
  } finally {
    loading.value = null
  }
}

// The drawer takes over: open it on the row and drop the detail stack
function openInDatabase(): void {
  if (!props.node.key) return
  databaseStore.openPanel()
  databaseStore.navigateToRecord(
    props.node.table,
    props.node.key.value as number | string,
    props.node.key.name
  )
  closeAll()
}
</script>

<template>
  <div class="flex flex-col gap-4 p-3 text-xs">
    <div class="flex items-center gap-3">
      <span class="font-mono text-sm theme-text-primary">{{ title }}</span>
      <span class="theme-text-muted">{{ node.table }}</span>
      <span
        v-if="!node.exists"
        class="rounded px-1.5 py-0.5 text-[10px] uppercase tracking-[.06em] bg-[var(--warning-color)]/15 text-[var(--warning-color)]"
      >
        not saved
      </span>
      <button
        v-if="node.key && node.exists"
        data-test="open-db"
        type="button"
        class="ml-auto flex items-center gap-1.5 rounded border theme-border px-2 py-1 text-[11px] theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
        @click="openInDatabase"
      >
        <Database class="h-3 w-3" />
        Open in Database
      </button>
    </div>

    <section>
      <h3 class="mb-1 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted">
        Attributes
      </h3>
      <table class="w-full font-mono">
        <tbody>
          <tr
            v-for="a in node.attributes"
            :key="a.n"
            :data-test="`attr-${a.n}`"
            class="border-b theme-border"
            :class="{ 'is-dirty': dirtyNames.has(a.n) }"
          >
            <td class="w-48 py-1 pr-3 align-top theme-text-secondary">
              <span v-if="dirtyNames.has(a.n)" class="mr-1 text-[var(--warning-color)]">●</span
              >{{ a.n }}
            </td>
            <td class="py-1 pr-3 break-all theme-text-primary"><ValueTree :node="a.v" /></td>
            <td class="w-32 py-1 text-right align-top theme-text-muted">{{ node.casts[a.n] ?? '' }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section v-if="node.dirty.length">
      <h3 class="mb-1 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted">Dirty</h3>
      <div
        v-for="d in node.dirty"
        :key="d.name"
        :data-test="`dirty-${d.name}`"
        class="flex items-center gap-2 py-1 font-mono"
      >
        <span class="w-48 theme-text-secondary">{{ d.name }}</span>
        <span class="theme-text-muted line-through">{{ summary(d.original) }}</span>
        <span class="theme-text-muted">→</span>
        <span class="theme-text-primary">{{ current(d.name) ? summary(current(d.name)!) : '' }}</span>
      </div>
    </section>

    <section v-if="node.relations.length">
      <h3 class="mb-1 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted">
        Relations
      </h3>
      <div v-for="r in node.relations" :key="r.name" class="border-b theme-border py-1">
        <div class="flex items-center gap-2 font-mono">
          <span class="w-48 theme-text-secondary">{{ r.name }}</span>
          <template v-if="r.loaded && r.v">
            <span class="theme-text-muted">{{ summary(r.v) }}</span>
          </template>
          <template v-else>
            <span class="theme-text-muted">not loaded</span>
            <button
              :data-test="`load-${r.name}`"
              type="button"
              class="ml-auto flex items-center gap-1 rounded border theme-border px-2 py-0.5 text-[11px] theme-text-secondary hover:theme-bg-hover hover:theme-text-primary disabled:opacity-50"
              :disabled="loading !== null || !node.key"
              @click="load(r)"
            >
              <Loader2 v-if="loading === r.name" class="h-3 w-3 animate-spin" />
              Load
            </button>
          </template>
        </div>
        <div v-if="r.loaded && r.v" class="pl-2 pt-1"><ValueTree :node="r.v" /></div>
      </div>
      <p class="mt-1 text-[11px] theme-text-muted">
        Relations without a return type are not detected.
      </p>
    </section>
  </div>
</template>
