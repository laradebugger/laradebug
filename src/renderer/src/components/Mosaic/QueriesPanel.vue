<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { ChevronDown, ChevronRight, Copy, Search, Database } from 'lucide-vue-next'
import type { ExecutionResult, SQLQuery, RunOrigin } from '@shared/types'
import { useModalStack } from '../../composables/useModalStack'
import { usePalette } from '../../composables/usePalette'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { originMatches } from '../../utils/hoverTrace'
import { inlineBindings } from '../../utils/sqlBindings'
import { useProjectStore } from '../../stores/projectStore'
import { shapeOf, formatMs } from '../../utils/ledger'
import MosaicPanel from './MosaicPanel.vue'
import TraceChip from './TraceChip.vue'
import AskButton from '../Assistant/AskButton.vue'
import { queryAttachment } from '../../assistant/context'

// The queries of the last run, one line each until clicked; chips lead back to the result that ran them
const { pushDetailModal } = useModalStack()
const databaseStore = useDatabaseStore()
const mosaic = useMosaicStore()
const projectStore = useProjectStore()

interface Token {
  text: string
  type: 'keyword' | 'string' | 'number' | 'placeholder' | 'identifier' | 'plain'
}

const props = defineProps<{ queries: SQLQuery[]; off?: boolean; result?: ExecutionResult | null }>()
const emit = defineEmits<{ toggleCapture: [] }>()

const rootRef = ref<HTMLDivElement | null>(null)
const totalMs = computed(() => props.queries.reduce((sum, q) => sum + q.time, 0))
const lastLine = computed(() => {
  const last = props.queries[props.queries.length - 1]
  return last ? `${formatMs(last.time)}  ${shapeOf(last.query)}` : ''
})

// Rows are one line until clicked
const openRows = ref(new Set<number>())
function toggleRow(i: number) {
  if (openRows.value.has(i)) openRows.value.delete(i)
  else openRows.value.add(i)
}

// Which rows a trace or a hover points at
const matches = (o: RunOrigin | undefined, line: number, block: number | null) =>
  originMatches(o, { line, block })
const flashed = ref<Set<number>>(new Set())
function isHit(q: SQLQuery): boolean {
  const h = mosaic.hover
  return (
    (h !== null && matches(q.origin, h.line, h.block)) ||
    flashed.value.has(props.queries.indexOf(q))
  )
}
let flashTimer: ReturnType<typeof setTimeout> | null = null
watch(
  () => mosaic.trace,
  async (trace) => {
    if (!trace || trace.target.kind !== 'queries') return
    const { line, block } = trace.target
    const projectId = projectStore.activeProjectId ?? ''
    if (mosaic.expanded && mosaic.expanded !== 'queries') mosaic.restore()
    if (mosaic.layout(projectId).collapsed.queries) mosaic.setCollapsed(projectId, 'queries', false)
    const hits = props.queries
      .map((q, i) => (matches(q.origin, line, block) ? i : -1))
      .filter((i) => i >= 0)
    flashed.value = new Set(hits)
    if (flashTimer) clearTimeout(flashTimer)
    flashTimer = setTimeout(() => (flashed.value = new Set()), 1200)
    await nextTick()
    if (hits.length) {
      rootRef.value
        ?.querySelectorAll('[data-test="query-row"]')
        [hits[0]]?.scrollIntoView({ block: 'nearest' })
    }
  }
)

// Bindings are escaped for the project's driver: backslashes matter on MySQL only
const dialect = computed(() =>
  ['mysql', 'mariadb'].includes(databaseStore.connectionInfo?.driver ?? '') ? 'mysql' : 'standard'
)
const inlined = (query: SQLQuery) => inlineBindings(query.query, query.bindings, dialect.value)

function copyQuery(query: SQLQuery) {
  navigator.clipboard.writeText(inlined(query))
}

// The query in the drawer's SQL tab, bindings inlined: not run until asked; Explain asks at once
function openInDatabase(query: SQLQuery) {
  databaseStore.openPanel()
  databaseStore.openSql(inlined(query))
}
function explainQuery(query: SQLQuery) {
  openInDatabase(query)
  void databaseStore.explainActive()
}

function copyAllQueries() {
  const allSql = props.queries.map(inlined).join(';\n\n')
  navigator.clipboard.writeText(allSql)
}

function openSearchModal() {
  usePalette().open({ group: 'captures', filter: 'sql' })
}

function openDetailModal(query: SQLQuery, index: number) {
  pushDetailModal('sql', query, `SQL Query #${index + 1}`, index)
}

// The time reads purple like the rail; a slow query (100 ms and up) takes the warning colour
const SLOW_MS = 100
function timeClass(timeMs: number): string {
  return timeMs >= SLOW_MS ? 'theme-warn' : 'theme-query'
}
// Token colours shared by the one-line shape and the opened SQL: keywords purple, numbers and ? in the
// value colour (amber in dark; the accent is ink in light and would read as plain text), strings green
const TOKEN_CLASS: Record<Token['type'], string> = {
  keyword: 'theme-query',
  string: 'text-[var(--success-color)]',
  number: 'theme-hl-key',
  placeholder: 'theme-hl-key font-bold',
  identifier: 'theme-text-secondary',
  plain: ''
}

// prettier-ignore
const keywords = new Set([
  'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'ON',
  'ORDER', 'BY', 'GROUP', 'HAVING', 'LIMIT', 'OFFSET',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
  'CREATE', 'ALTER', 'DROP', 'TABLE', 'INDEX',
  'AS', 'IN', 'NOT', 'NULL', 'IS', 'LIKE', 'BETWEEN', 'EXISTS', 'DISTINCT',
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'ASC', 'DESC'
])

// prettier-ignore
const _newLineKeywords = new Set([
  'FROM', 'WHERE', 'AND', 'OR', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER',
  'ORDER', 'GROUP', 'HAVING', 'LIMIT', 'OFFSET', 'SET', 'VALUES'
])

// prettier-ignore
const _indentKeywords = new Set(['AND', 'OR', 'ON'])
;(void _newLineKeywords, _indentKeywords) // Reserved for advanced formatting

function formatSql(query: string): string {
  // Normalize whitespace
  let sql = query.replace(/\s+/g, ' ').trim()

  // prettier-ignore
  const clauses = [
    'FROM', 'WHERE', 'AND', 'OR', 'JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'INNER JOIN', 'OUTER JOIN',
    'ORDER BY', 'GROUP BY', 'HAVING', 'LIMIT', 'OFFSET', 'SET', 'VALUES'
  ]

  for (const clause of clauses) {
    const regex = new RegExp(`\\s+(${clause})\\b`, 'gi')
    const indent = ['AND', 'OR', 'ON'].includes(clause.toUpperCase()) ? '    ' : ''
    sql = sql.replace(regex, `\n${indent}$1`)
  }

  // Handle ON clause (indent it under JOIN)
  sql = sql.replace(/\s+ON\b/gi, '\n    ON')

  return sql
}

function tokenize(query: string): Token[] {
  const tokens: Token[] = []
  let i = 0

  while (i < query.length) {
    // Skip whitespace but preserve it
    if (/\s/.test(query[i])) {
      let ws = ''
      while (i < query.length && /\s/.test(query[i])) {
        ws += query[i]
        i++
      }
      tokens.push({ text: ws, type: 'plain' })
      continue
    }

    // Backtick identifiers
    if (query[i] === '`') {
      let ident = '`'
      i++
      while (i < query.length && query[i] !== '`') {
        ident += query[i]
        i++
      }
      if (i < query.length) {
        ident += '`'
        i++
      }
      tokens.push({ text: ident, type: 'identifier' })
      continue
    }

    // String literals
    if (query[i] === "'") {
      let str = "'"
      i++
      while (i < query.length && query[i] !== "'") {
        if (query[i] === '\\' && i + 1 < query.length) {
          str += query[i] + query[i + 1]
          i += 2
        } else {
          str += query[i]
          i++
        }
      }
      if (i < query.length) {
        str += "'"
        i++
      }
      tokens.push({ text: str, type: 'string' })
      continue
    }

    // Placeholder
    if (query[i] === '?') {
      tokens.push({ text: '?', type: 'placeholder' })
      i++
      continue
    }

    // Numbers
    if (/\d/.test(query[i])) {
      let num = ''
      while (i < query.length && /[\d.]/.test(query[i])) {
        num += query[i]
        i++
      }
      tokens.push({ text: num, type: 'number' })
      continue
    }

    // Words (keywords or plain text)
    if (/[a-zA-Z_]/.test(query[i])) {
      let word = ''
      while (i < query.length && /[a-zA-Z_0-9]/.test(query[i])) {
        word += query[i]
        i++
      }
      const isKeyword = keywords.has(word.toUpperCase())
      tokens.push({ text: word, type: isKeyword ? 'keyword' : 'plain' })
      continue
    }

    // Other characters (operators, punctuation)
    tokens.push({ text: query[i], type: 'plain' })
    i++
  }

  return tokens
}
</script>

<template>
  <MosaicPanel
    id="queries"
    title="Queries"
    :count="queries.length"
    :off="off"
    :last-line="lastLine"
    @toggle-capture="emit('toggleCapture')"
  >
    <template #extra>{{ queries.length ? formatMs(totalMs) : '' }}</template>
    <template #tools>
      <button
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
        :disabled="queries.length === 0"
        title="Search queries"
        aria-label="Search queries"
        @click="openSearchModal"
      >
        <Search class="h-3 w-3" />
      </button>
      <button
        type="button"
        class="grid h-5 w-5 place-items-center rounded transition-colors"
        :class="
          databaseStore.isOpen
            ? 'theme-accent theme-bg-tertiary'
            : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
        "
        title="Toggle database viewer"
        aria-label="Toggle database viewer"
        @click="databaseStore.togglePanel()"
      >
        <Database class="h-3 w-3" />
      </button>
      <button
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
        :disabled="queries.length === 0"
        title="Copy all queries"
        aria-label="Copy all queries"
        @click="copyAllQueries"
      >
        <Copy class="h-3 w-3" />
      </button>
    </template>

    <div ref="rootRef">
      <div
        v-for="(query, index) in queries"
        :key="index"
        data-test="query-row"
        class="query-row group relative border-b theme-border font-mono text-[11px] transition-colors"
        :class="{ 'trace-hit': isHit(query) }"
      >
        <AskButton
          v-if="result && result.sqlQueries[index] === query"
          :attachment="() => queryAttachment(result!, index)"
          class="absolute right-2 top-[6px]"
        />
        <button
          type="button"
          class="flex w-full items-center gap-2 py-[7px] pl-2.5 text-left hover:theme-bg-hover"
          :class="result ? 'pr-12' : 'pr-3'"
          :aria-expanded="openRows.has(index)"
          @click="toggleRow(index)"
        >
          <component
            :is="openRows.has(index) ? ChevronDown : ChevronRight"
            class="h-3 w-3 flex-none theme-text-muted"
          />
          <span data-test="query-index" class="flex-none theme-text-muted">{{ index + 1 }}</span>
          <span data-test="query-time" class="w-12 flex-none" :class="timeClass(query.time)">{{
            formatMs(query.time)
          }}</span>
          <TraceChip :origin="query.origin" />
          <span
            v-if="query.source"
            data-test="query-source"
            class="flex-none rounded px-1.5 font-sans text-[10px] theme-bg-tertiary theme-text-secondary"
            :title="query.source === 'ray' ? 'Reported by ray()' : 'Reported by ds()'"
            >{{ query.source === 'laradumps' ? 'ds' : 'ray' }}</span
          >
          <span class="min-w-0 flex-1 truncate theme-text-secondary"
            ><template v-for="(token, _t) in tokenize(shapeOf(query.query))" :key="_t"
              ><span
                :data-test="token.type === 'keyword' ? 'sql-kw' : undefined"
                :class="TOKEN_CLASS[token.type]"
                >{{ token.text }}</span
              ></template
            ></span
          >
        </button>
        <div v-if="openRows.has(index)" data-test="query-open" class="px-3 pb-2.5 pl-[34px]">
          <pre
            class="m-0 whitespace-pre-wrap break-words leading-[19px] theme-text-secondary"
          ><template v-for="(token, _t) in tokenize(formatSql(query.query))" :key="_t"><span
              :class="TOKEN_CLASS[token.type]"
            >{{ token.text }}</span></template></pre>
          <div
            class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] theme-text-muted"
          >
            <span v-if="query.bindings.length"
              >Bindings:
              <span v-for="(b, i) in query.bindings" :key="i" class="theme-text-secondary"
                >{{ i ? ', ' : '' }}{{ typeof b === 'string' ? `'${b}'` : String(b) }}</span
              ></span
            >
            <span v-if="query.connection">{{ query.connection }}</span>
            <button type="button" class="hover:theme-text-primary" @click="copyQuery(query)">
              Copy
            </button>
            <button
              data-test="open-in-database"
              type="button"
              class="hover:theme-text-primary"
              title="This query in a SQL tab of the drawer"
              @click="openInDatabase(query)"
            >
              Open in Database
            </button>
            <button
              data-test="explain-query"
              type="button"
              class="hover:theme-text-primary"
              title="The driver's plan for this query, in the drawer"
              @click="explainQuery(query)"
            >
              Explain
            </button>
            <button
              type="button"
              class="hover:theme-text-primary"
              @click="openDetailModal(query, index)"
            >
              Open in modal
            </button>
          </div>
        </div>
      </div>
    </div>
  </MosaicPanel>
</template>

<style>
/* The rail is the panel's colour, as on the boards: purple for queries */
.query-row {
  box-shadow: inset 2px 0 0 var(--query-color);
}
</style>
