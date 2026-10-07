<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useHighlight } from '../../../composables/useHighlight'

const props = defineProps<{
  value: unknown
  focused?: boolean
  query?: string
}>()

const { highlight } = useHighlight()

const pretty = computed(() => {
  const v = props.value
  if (v === null || v === undefined) return 'null'
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v, null, 2)
    } catch {
      return String(v)
    }
  }
  if (typeof v === 'string') {
    try {
      return JSON.stringify(JSON.parse(v), null, 2)
    } catch {
      return v
    }
  }
  return String(v)
})

const summary = computed(() => {
  const v = props.value
  let parsed: unknown = v
  if (typeof v === 'string') {
    try {
      parsed = JSON.parse(v)
    } catch {
      return `${v.length} chars`
    }
  }
  if (parsed === null) return 'null'
  if (Array.isArray(parsed)) return `[${parsed.length} items]`
  if (typeof parsed === 'object') {
    const keys = Object.keys(parsed as object)
    return `{${keys.length} ${keys.length === 1 ? 'key' : 'keys'}}`
  }
  return String(parsed)
})

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function injectMatches(html: string, query: string): string {
  const q = query.trim()
  if (!q) return html
  // Match `q` case-insensitively, but only when NOT inside an HTML tag.
  // The negative lookahead ensures the match isn't followed by a tag-closing `>`
  // before a tag-opening `<`, which means we're between tags (in text content).
  const re = new RegExp(`(${escapeRegex(q)})(?![^<]*>)`, 'gi')
  return html.replace(re, '<mark class="match-hl">$1</mark>')
}

const highlighted = ref('')

async function refresh() {
  const base = await highlight(pretty.value, 'json')
  highlighted.value = props.query ? injectMatches(base, props.query) : base
}

watch(() => [pretty.value, props.query], refresh, { immediate: true })
</script>

<template>
  <div class="json-renderer" :class="{ 'is-focused': focused }">
    <div v-if="!focused" class="text-[10px] theme-text-muted mb-1 font-mono">{{ summary }}</div>
    <pre
      class="hljs rounded border theme-border text-[11px] leading-relaxed overflow-auto p-2 theme-bg-secondary"
      :class="focused ? 'max-h-full' : 'max-h-[240px]'"
    ><code v-html="highlighted" /></pre>
  </div>
</template>

<style scoped>
.json-renderer :deep(.hljs) {
  background: transparent;
  padding: 0;
}
.json-renderer :deep(mark.match-hl) {
  background: color-mix(in srgb, var(--accent-color) 35%, transparent);
  color: inherit;
  padding: 0 1px;
  border-radius: 2px;
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent-color) 50%, transparent);
}
</style>
