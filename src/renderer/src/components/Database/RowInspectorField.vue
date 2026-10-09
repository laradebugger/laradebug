<script setup lang="ts">
import { computed, ref } from 'vue'
import { Key, Maximize2, Copy, Check, ArrowUpRight } from 'lucide-vue-next'
import type { ColumnInfo, ParsedColumnType } from '@shared/types'
import NullRenderer from './renderers/NullRenderer.vue'
import BooleanRenderer from './renderers/BooleanRenderer.vue'
import NumberRenderer from './renderers/NumberRenderer.vue'
import StringRenderer from './renderers/StringRenderer.vue'
import JsonRenderer from './renderers/JsonRenderer.vue'
import DateRenderer from './renderers/DateRenderer.vue'
import BlobRenderer from './renderers/BlobRenderer.vue'
import HighlightedText from './renderers/HighlightedText.vue'

const props = defineProps<{
  column: ColumnInfo
  parsedType: ParsedColumnType
  value: unknown
  edited?: boolean
  isForeignKey?: boolean
  /** True when this field is rendered as the single focused field in the modal */
  focused?: boolean
  /** Current filter query — used to highlight matches in column names and values */
  query?: string
}>()

const emit = defineEmits<{
  expand: []
  fkJump: []
}>()

const isNull = computed(() => props.value === null || props.value === undefined)

/** Content-based JSON detection for text columns (e.g. MariaDB reports json as longtext) */
const looksLikeJson = computed(() => {
  if (props.parsedType.category === 'json') return false
  if (typeof props.value !== 'string') return false
  const trimmed = props.value.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return false
  try {
    JSON.parse(trimmed)
    return true
  } catch {
    return false
  }
})

/** A "large" field is auto-collapsed in the list and gets an expand button. */
const isLarge = computed(() => {
  if (isNull.value) return false
  const cat = props.parsedType.category
  if (cat === 'json' || cat === 'binary' || looksLikeJson.value) return true
  if (typeof props.value === 'string' && props.value.length > 200) return true
  if (typeof props.value === 'string' && props.value.includes('\n')) return true
  return false
})

const typePillLabel = computed(() => {
  const raw = props.parsedType.raw?.trim() || props.parsedType.category
  return raw.length > 18 ? props.parsedType.category : raw
})

const copied = ref(false)

async function copyValue() {
  let text = ''
  if (isNull.value) text = ''
  else if (typeof props.value === 'object') {
    try {
      text = JSON.stringify(props.value, null, 2)
    } catch {
      text = String(props.value)
    }
  } else {
    text = String(props.value)
  }
  try {
    await navigator.clipboard.writeText(text)
    copied.value = true
    setTimeout(() => (copied.value = false), 1200)
  } catch {
    // no-op
  }
}
</script>

<template>
  <div
    class="row-inspector-field"
    :class="{
      'is-edited': edited,
      'is-focused': focused,
      'is-large': isLarge
    }"
  >
    <div class="field-header">
      <div class="field-label">
        <Key v-if="column.isPrimary" class="w-3 h-3 theme-hl-key flex-shrink-0" />
        <span class="font-medium theme-text-primary truncate" :title="column.name">
          <HighlightedText :text="column.name" :query="query" />
        </span>
        <span class="type-pill" :title="parsedType.raw">{{ typePillLabel }}</span>
        <span v-if="!column.nullable" class="not-null-marker" title="NOT NULL">•</span>
      </div>
      <div class="field-actions">
        <button
          v-if="isForeignKey && !isNull"
          class="btn-quiet action-btn"
          title="Jump to referenced record"
          @click="emit('fkJump')"
        >
          <ArrowUpRight class="w-3.5 h-3.5 theme-hl-link" />
        </button>
        <button class="btn-quiet action-btn" title="Copy value" @click="copyValue">
          <Check v-if="copied" class="w-3.5 h-3.5 theme-ok" />
          <Copy v-else class="w-3.5 h-3.5" />
        </button>
        <button
          v-if="isLarge && !focused"
          class="btn-quiet action-btn"
          title="Expand to focus view"
          @click="emit('expand')"
        >
          <Maximize2 class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <div class="field-value" :class="{ 'value-large': isLarge, 'value-focused': focused }">
      <NullRenderer v-if="isNull" />
      <BooleanRenderer v-else-if="parsedType.category === 'boolean'" :value="value" />
      <NumberRenderer
        v-else-if="parsedType.category === 'integer' || parsedType.category === 'decimal'"
        :value="value"
        :parsed-type="parsedType"
        :query="query"
      />
      <DateRenderer
        v-else-if="
          parsedType.category === 'date' ||
          parsedType.category === 'datetime' ||
          parsedType.category === 'time'
        "
        :value="value"
        :kind="parsedType.category"
        :query="query"
      />
      <JsonRenderer
        v-else-if="parsedType.category === 'json'"
        :value="value"
        :focused="focused"
        :query="query"
      />
      <BlobRenderer v-else-if="parsedType.category === 'binary'" :value="value" />
      <span v-else-if="parsedType.category === 'enum'" class="enum-pill">
        <HighlightedText :text="String(value)" :query="query" />
      </span>
      <JsonRenderer
        v-else-if="looksLikeJson"
        :value="value"
        :focused="focused"
        :query="query"
      />
      <StringRenderer
        v-else
        :value="value"
        :focused="focused"
        :mono="parsedType.category === 'uuid'"
        :query="query"
      />
    </div>
  </div>
</template>

<style scoped>
.row-inspector-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--theme-border, rgba(255, 255, 255, 0.06));
}

.row-inspector-field.is-edited {
  border-left: 2px solid var(--accent-color);
  padding-left: calc(0.75rem - 2px);
}

.row-inspector-field.is-focused {
  flex: 1;
  min-height: 0;
  padding: 0;
  border-bottom: none;
}

.field-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.field-label {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.75rem;
  min-width: 0;
}

.type-pill {
  font-size: 9px;
  font-family: ui-monospace, monospace;
  padding: 1px 5px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--query-color) 12%, transparent);
  color: var(--query-color);
  border: 1px solid color-mix(in srgb, var(--query-color) 30%, transparent);
  white-space: nowrap;
}

.not-null-marker {
  color: var(--error-color);
  font-weight: bold;
  font-size: 10px;
}

.field-actions {
  display: flex;
  align-items: center;
  gap: 0.125rem;
  opacity: 0;
  transition: opacity 0.15s ease;
}

.row-inspector-field:hover .field-actions,
.row-inspector-field.is-focused .field-actions {
  opacity: 1;
}

.action-btn {
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  color: var(--theme-text-secondary, rgba(255, 255, 255, 0.6));
  transition: background 0.15s ease, color 0.15s ease;
}

.action-btn:hover {
  background: var(--theme-bg-hover, rgba(255, 255, 255, 0.06));
  color: var(--theme-text-primary, rgba(255, 255, 255, 0.9));
}

.field-value {
  font-size: 12px;
  padding-left: 14px;
  min-width: 0;
  word-break: break-word;
}

.field-value.value-focused {
  flex: 1;
  min-height: 0;
  padding-left: 0;
  display: flex;
  flex-direction: column;
}

.field-value.value-focused :deep(.json-renderer) {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.field-value.value-focused :deep(pre) {
  flex: 1;
}

.enum-pill {
  display: inline-flex;
  padding: 2px 8px;
  border-radius: 9999px;
  background: color-mix(in srgb, var(--info-color) 12%, transparent);
  color: var(--info-color);
  border: 1px solid color-mix(in srgb, var(--info-color) 30%, transparent);
  font-size: 10px;
  font-family: ui-monospace, monospace;
}
</style>
