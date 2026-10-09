<script setup lang="ts">
import { computed } from 'vue'
import { FileCode2, Loader2, Play, Check, FolderOpen, X, Undo2, Eye } from 'lucide-vue-next'
import type { MigrationCardState } from '../../stores/aiStore'
import { migrationGated } from '@shared/migration'
import { highlightCode } from '../../assistant/markdown'
import { diffLines, hunks } from '../../utils/diff'
import DiffView from './DiffView.vue'

// A migration the model proposed: the SQL --pretend printed, the PHP, and what can be done with it
const props = defineProps<{ card: MigrationCardState }>()
type Action =
  | 'preview'
  | 'writeAndMigrate'
  | 'write'
  | 'openInEditor'
  | 'deny'
  | 'migrate'
  | 'rollback'
const emit = defineEmits<{ action: [a: Action] }>()

const req = computed(() => props.card.request)
const gated = computed(() => migrationGated(req.value))
const sqlHtml = computed(() =>
  highlightCode(req.value.sql.join(';\n') + (req.value.sql.length ? ';' : ''), 'sql')
)
const phpHtml = computed(() => highlightCode(req.value.source, 'php'))
const diff = computed(() =>
  req.value.previous === null ? null : hunks(diffLines(req.value.previous, req.value.source))
)

const STATE_LABEL: Record<MigrationCardState['state'], string> = {
  pending: '',
  written: 'written',
  migrated: 'migrated',
  rolledBack: 'rolled back',
  denied: 'declined',
  replaced: 'replaced',
  expired: 'expired'
}

// Which buttons, in order; the first is ⌘↵ on a pending card
const actions = computed<{ id: Action; label: string; primary?: boolean }[]>(() => {
  const s = props.card.state
  if (s === 'pending') {
    return gated.value
      ? [
          { id: 'write', label: 'Write file', primary: true },
          { id: 'openInEditor', label: 'Open in editor' },
          { id: 'deny', label: 'Deny' }
        ]
      : req.value.held
        ? [
            // the preview would run the migration's PHP: only on the user's word
            { id: 'preview', label: 'Preview SQL', primary: true },
            { id: 'write', label: 'Write file' },
            { id: 'openInEditor', label: 'Open in editor' },
            { id: 'deny', label: 'Deny' }
          ]
        : [
            { id: 'writeAndMigrate', label: 'Write and migrate', primary: true },
            { id: 'write', label: 'Write file' },
            { id: 'openInEditor', label: 'Open in editor' },
            { id: 'deny', label: 'Deny' }
          ]
  }
  if (s === 'written' || s === 'rolledBack') {
    return gated.value
      ? [{ id: 'openInEditor', label: 'Open in editor' }]
      : [
          { id: 'migrate', label: 'Migrate' },
          { id: 'openInEditor', label: 'Open in editor' }
        ]
  }
  if (s === 'migrated') {
    return gated.value
      ? [{ id: 'openInEditor', label: 'Open in editor' }]
      : [
          { id: 'rollback', label: 'Roll back' },
          { id: 'openInEditor', label: 'Open in editor' }
        ]
  }
  return []
})
const ICONS = {
  preview: Eye,
  writeAndMigrate: Play,
  write: Check,
  openInEditor: FolderOpen,
  deny: X,
  migrate: Play,
  rollback: Undo2
}
</script>

<template>
  <div
    data-test="migration-card"
    class="rounded-lg border theme-border theme-bg-primary text-[12px] theme-text-primary"
    :class="{
      'card-production': req.production && card.state === 'pending',
      'opacity-60': card.state === 'replaced' || card.state === 'denied' || card.state === 'expired'
    }"
  >
    <div class="flex h-8 items-center gap-2 px-3">
      <FileCode2 class="h-3.5 w-3.5 flex-none theme-accent" />
      <span data-test="migration-title" class="min-w-0 truncate font-medium"
        >Migration · {{ req.description }}</span
      >
      <span
        v-if="req.breakGlass"
        data-test="migration-break-glass"
        class="flex-none rounded px-1.5 text-[10px] font-semibold uppercase tracking-[.06em] text-error"
        >break glass</span
      >
      <span
        v-if="STATE_LABEL[card.state]"
        class="ml-auto flex-none font-mono text-[11px] theme-text-muted"
        >{{ STATE_LABEL[card.state] }}</span
      >
      <Loader2
        v-if="card.busy"
        class="h-3 w-3 flex-none animate-spin theme-accent"
        :class="{ 'ml-auto': !STATE_LABEL[card.state] }"
      />
    </div>
    <p
      v-if="req.production"
      data-test="migration-production"
      class="m-0 border-t theme-border px-3 py-1.5 text-[11px] text-error"
    >
      <span class="font-semibold">Production</span> · {{ req.production.join('; ') }} ·
      {{ req.breakGlass ? 'break glass: Migrate runs here' : 'the deploy runs it' }}
    </p>
    <p
      v-else-if="req.target === 'ssh'"
      class="m-0 border-t theme-border px-3 py-1.5 text-[11px] theme-text-muted"
    >
      SSH target: the file is written to the local project; the deploy runs it
    </p>
    <div data-test="migration-sql" class="border-t theme-border">
      <pre
        v-if="req.sql.length"
        class="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-[11.5px] leading-[18px]"
      ><code class="hljs" v-html="sqlHtml"></code></pre>
      <p
        v-else-if="req.held"
        data-test="migration-held"
        class="m-0 px-3 py-2 text-[11px] theme-text-muted"
      >
        Not previewed: {{ req.held }}
      </p>
      <p v-else class="m-0 px-3 py-2 text-[11px] theme-text-muted">No SQL preview</p>
    </div>
    <p
      v-if="req.previewNote"
      data-test="migration-note"
      class="m-0 border-t theme-border px-3 py-1.5 text-[11px] text-warning"
    >
      {{ req.previewNote }}
    </p>
    <p
      v-if="req.driver === 'mysql' && !gated"
      data-test="migration-mysql"
      class="m-0 border-t theme-border px-3 py-1.5 text-[11px] theme-text-muted"
    >
      MySQL runs this without a transaction: if it fails halfway, part of it may stay
    </p>
    <p
      v-if="req.replacesFile && card.state === 'pending'"
      data-test="migration-replaces"
      class="m-0 border-t theme-border px-3 py-1.5 text-[11px] theme-text-muted"
    >
      Write replaces the file written earlier: <span class="font-mono">{{ req.replacesFile }}</span>
    </p>
    <details data-test="migration-php" class="border-t theme-border">
      <summary class="cursor-pointer px-3 py-1.5 text-[11px] theme-text-muted">
        PHP · {{ card.path ?? req.name }}
      </summary>
      <DiffView v-if="diff" :hunks="diff" />
      <pre
        v-else
        class="m-0 max-h-64 overflow-auto px-3 py-2 font-mono text-[11.5px] leading-[18px]"
      ><code class="hljs" v-html="phpHtml"></code></pre>
    </details>
    <p
      v-if="card.result"
      data-test="migration-result"
      class="m-0 border-t theme-border px-3 py-1.5 text-[11px] theme-text-muted"
    >
      {{ card.result }}
    </p>
    <template v-if="card.error">
      <p
        data-test="migration-error"
        class="m-0 border-t theme-border px-3 py-1.5 text-[11px] text-error"
      >
        {{ card.error
        }}<template v-if="req.driver === 'mysql' && card.state === 'written'">
          · part of it may have run; check the table</template
        >
      </p>
      <pre
        v-if="card.output"
        data-test="migration-output"
        class="m-0 max-h-32 overflow-auto px-3 py-1.5 font-mono text-[11px] theme-text-muted"
        >{{ card.output }}</pre
      >
    </template>
    <p
      v-if="card.state === 'expired'"
      data-test="migration-expired"
      class="m-0 border-t theme-border px-3 py-1.5 text-[11px] theme-text-muted"
    >
      Expired: the request ended with the app; ask again
    </p>
    <p
      v-if="card.state === 'replaced'"
      class="m-0 border-t theme-border px-3 py-1.5 text-[11px] theme-text-muted"
    >
      Replaced by the proposal below
    </p>
    <div
      v-if="actions.length"
      class="flex flex-wrap items-center gap-1.5 border-t theme-border px-3 py-1.5"
    >
      <!-- one action is the primary (⌘↵); the rest are secondary -->
      <template v-for="a in actions" :key="a.id">
        <button
          v-if="a.primary"
          :data-test="`mig-${a.id}`"
          type="button"
          :disabled="card.busy"
          class="btn-primary flex h-6 items-center gap-1.5 whitespace-nowrap rounded px-2.5 text-[11px] font-semibold"
          @click="emit('action', a.id)"
        >
          <component :is="ICONS[a.id]" class="h-3 w-3" /> {{ a.label }}
          <kbd class="font-mono text-[10px] opacity-60">⌘↵</kbd>
        </button>
        <button
          v-else
          :data-test="`mig-${a.id}`"
          type="button"
          :disabled="card.busy"
          class="btn-secondary flex h-6 items-center gap-1.5 whitespace-nowrap rounded px-2.5 text-[11px]"
          @click="emit('action', a.id)"
        >
          <component :is="ICONS[a.id]" class="h-3 w-3" /> {{ a.label }}
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.card-production {
  border-color: var(--error-color);
}
</style>
