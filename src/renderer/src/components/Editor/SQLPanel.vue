<script setup lang="ts">
import { computed } from 'vue'
import { X, Copy, Clock, Search, Database } from 'lucide-vue-next'
import { useModalStack } from '../../composables/useModalStack'
import { usePalette } from '../../composables/usePalette'
import { useDatabaseStore } from '../../stores/databaseStore'
import type { SQLQuery } from '../../stores/sessionStore'
import NoticeBar from '../UI/NoticeBar.vue'

const { pushDetailModal } = useModalStack()
const databaseStore = useDatabaseStore()

interface Token {
  text: string
  type: 'keyword' | 'string' | 'number' | 'placeholder' | 'identifier' | 'plain'
}

const props = withDefaults(
  defineProps<{
    queries: SQLQuery[]
    showClose?: boolean
  }>(),
  {
    showClose: true
  }
)

const emit = defineEmits<{
  close: []
}>()

const totalTime = computed(() => {
  return props.queries.reduce((sum, q) => sum + q.time, 0).toFixed(2)
})

function copyQuery(query: SQLQuery) {
  // Replace placeholders with actual values
  let sql = query.query
  query.bindings.forEach((binding) => {
    const value = typeof binding === 'string' ? `'${binding}'` : String(binding)
    sql = sql.replace('?', value)
  })
  navigator.clipboard.writeText(sql)
}

function copyAllQueries() {
  const allSql = props.queries
    .map((q) => {
      let sql = q.query
      q.bindings.forEach((binding) => {
        const value = typeof binding === 'string' ? `'${binding}'` : String(binding)
        sql = sql.replace('?', value)
      })
      return sql
    })
    .join(';\n\n')
  navigator.clipboard.writeText(allSql)
}

function openSearchModal() {
  usePalette().open({ group: 'captures', filter: 'sql' })
}

function openDetailModal(query: SQLQuery, index: number) {
  pushDetailModal('sql', query, `SQL Query #${index + 1}`, index)
}

// Slow query detection thresholds
function getQuerySpeedBgClass(timeMs: number): string {
  if (timeMs < 10) {
    return 'bg-emerald-500/20 text-emerald-400' // Fast
  } else if (timeMs < 100) {
    return 'bg-amber-500/20 text-amber-400' // Medium
  } else {
    return 'bg-red-500/20 text-red-400' // Slow
  }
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
  <div class="flex flex-col h-full theme-bg-secondary">
    <!-- Header -->
    <div
      class="flex items-center justify-between px-3 py-1.5 theme-bg-primary border-b theme-border"
    >
      <div class="flex items-center gap-2">
        <span class="text-xs font-medium theme-text-muted uppercase tracking-wider"
          >SQL Queries</span
        >
        <!-- Search Icon -->
        <button
          class="w-5 h-5 flex items-center justify-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30"
          @click="openSearchModal"
          :disabled="queries.length === 0"
          title="Search queries"
        >
          <Search class="w-3 h-3" />
        </button>
        <!-- Database Icon -->
        <button
          class="w-5 h-5 flex items-center justify-center rounded transition-colors"
          :class="
            databaseStore.isOpen
              ? 'bg-purple-500/20 text-purple-400 hover:bg-purple-500/30'
              : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
          "
          @click="databaseStore.togglePanel()"
          title="Toggle database viewer"
        >
          <Database class="w-3 h-3" />
        </button>
        <span
          v-if="queries.length > 0"
          class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-blue-500/20 text-blue-400"
        >
          {{ queries.length }}
        </span>
      </div>
      <div class="flex items-center gap-2">
        <!-- Total time -->
        <span v-if="queries.length > 0" class="flex items-center gap-1 text-xs theme-text-muted">
          <Clock class="w-3 h-3" />
          {{ totalTime }}ms
        </span>

        <!-- Copy All Button -->
        <button
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30"
          @click="copyAllQueries"
          :disabled="queries.length === 0"
          title="Copy all queries"
        >
          <Copy class="w-3.5 h-3.5" />
        </button>

        <!-- Close Button -->
        <button
          v-if="showClose"
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          @click="emit('close')"
          title="Close SQL panel"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
    <NoticeBar scope="queries" />

    <!-- Content -->
    <div class="flex-1 overflow-auto p-3">
      <div
        v-if="queries.length === 0"
        class="flex items-center justify-center h-full theme-text-muted text-sm"
      >
        <span>No SQL queries captured</span>
      </div>

      <div v-else class="space-y-3">
        <div
          v-for="(query, index) in queries"
          :key="index"
          class="rounded-lg border theme-border overflow-hidden theme-bg-secondary/50 cursor-pointer hover:border-accent/50 transition-colors"
          @click="openDetailModal(query, index)"
        >
          <!-- Query Header -->
          <div
            class="flex items-center justify-between px-3 py-1.5 theme-bg-tertiary/50 border-b theme-border"
          >
            <div class="flex items-center gap-2">
              <span
                class="px-1.5 py-0.5 text-[10px] font-bold rounded bg-blue-500/20 text-blue-400"
              >
                {{ index + 1 }}
              </span>
              <span
                class="flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded"
                :class="getQuerySpeedBgClass(query.time)"
              >
                <Clock class="w-3 h-3" />
                {{ query.time.toFixed(2) }}ms
              </span>
            </div>
            <button
              class="w-5 h-5 flex items-center justify-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary transition-colors"
              @click.stop="copyQuery(query)"
              title="Copy query"
            >
              <Copy class="w-3 h-3" />
            </button>
          </div>

          <!-- Query Content with tokenized highlighting -->
          <pre
            class="p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words m-0 theme-text-primary"
          ><template v-for="(token, _idx) in tokenize(formatSql(query.query))" :key="_idx"><span
              :class="{
                'text-blue-400 font-semibold': token.type === 'keyword',
                'text-emerald-400': token.type === 'string',
                'text-orange-400': token.type === 'number',
                'text-amber-400 font-bold': token.type === 'placeholder',
                'text-cyan-400': token.type === 'identifier',
                'theme-text-primary': token.type === 'plain'
              }"
            >{{ token.text }}</span></template></pre>

          <!-- Bindings -->
          <div
            v-if="query.bindings.length > 0"
            class="px-3 py-2 theme-bg-tertiary/30 border-t theme-border text-xs"
          >
            <span class="theme-text-muted">Bindings: </span>
            <span
              v-for="(binding, bIndex) in query.bindings"
              :key="bIndex"
              class="inline-block px-1.5 py-0.5 mr-1 mb-1 rounded theme-bg-tertiary theme-text-primary font-mono"
            >
              {{ typeof binding === 'string' ? `"${binding}"` : binding }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
