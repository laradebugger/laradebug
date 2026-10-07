<script setup lang="ts">
import { ref, computed, onMounted, nextTick } from 'vue'
import { Maximize2 } from 'lucide-vue-next'
import type { ParsedColumnType } from '@shared/types'
import { getStepForScale } from '../../utils/parseColumnType'

const props = defineProps<{
  parsedType: ParsedColumnType
  modelValue: string
  isNull: boolean
  nullable: boolean
}>()

const emit = defineEmits<{
  confirm: []
  cancel: []
  'tab-next': []
  'tab-prev': []
  'set-null': []
  'open-json-modal': []
  'update:modelValue': [value: string]
}>()

const inputRef = ref<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null>(null)

const localValue = computed({
  get: () => props.modelValue,
  set: (v: string) => emit('update:modelValue', v)
})

// Datetime value normalization: space ↔ T for native picker
const datetimeValue = computed({
  get: () => props.modelValue.replace(' ', 'T'),
  set: (v: string) => emit('update:modelValue', v.replace('T', ' '))
})

const charCount = computed(() => {
  if (props.parsedType.category !== 'text' || !props.parsedType.maxLength) return null
  return `${props.modelValue.length}/${props.parsedType.maxLength}`
})

const isLongText = computed(() => {
  if (props.parsedType.category !== 'text') return false
  return !props.parsedType.maxLength || props.parsedType.maxLength > 255
})

const numberStep = computed(() => {
  if (props.parsedType.category === 'integer') return '1'
  if (props.parsedType.category === 'decimal') return getStepForScale(props.parsedType.scale)
  return '1'
})

// Show NULL toggle for nullable non-boolean/non-binary types
// (boolean handles NULL as a 3rd select option)
const showNullToggle = computed(() => {
  return (
    props.nullable &&
    props.parsedType.category !== 'boolean' &&
    props.parsedType.category !== 'binary' &&
    props.parsedType.category !== 'enum'
  )
})

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !(event.target instanceof HTMLTextAreaElement)) {
    event.preventDefault()
    emit('confirm')
  } else if (event.key === 'Escape') {
    event.preventDefault()
    emit('cancel')
  } else if (event.key === 'Tab') {
    event.preventDefault()
    if (event.shiftKey) {
      emit('tab-prev')
    } else {
      emit('tab-next')
    }
  }
}

function handleBlur() {
  emit('confirm')
}

onMounted(async () => {
  await nextTick()
  if (inputRef.value) {
    inputRef.value.focus()
    if ('select' in inputRef.value && typeof inputRef.value.select === 'function') {
      // Don't select for selects
      if (!(inputRef.value instanceof HTMLSelectElement)) {
        inputRef.value.select()
      }
    }
  }
})
</script>

<template>
  <div class="cell-editor" @click.stop>
    <!-- Binary: read-only -->
    <template v-if="parsedType.category === 'binary'">
      <span class="cell-readonly">[BLOB]</span>
    </template>

    <!-- Boolean: select with True/False/NULL -->
    <template v-else-if="parsedType.category === 'boolean'">
      <select
        ref="inputRef"
        :value="localValue"
        class="cell-input cell-select select-text"
        @change="localValue = ($event.target as HTMLSelectElement).value"
        @keydown="handleKeydown"
        @blur="handleBlur"
      >
        <option value="1">True</option>
        <option value="0">False</option>
        <option v-if="nullable" value="NULL">NULL</option>
      </select>
    </template>

    <!-- Enum: select with parsed values -->
    <template v-else-if="parsedType.category === 'enum'">
      <select
        ref="inputRef"
        :value="localValue"
        class="cell-input cell-select select-text"
        @change="localValue = ($event.target as HTMLSelectElement).value"
        @keydown="handleKeydown"
        @blur="handleBlur"
      >
        <option v-if="nullable" value="NULL">NULL</option>
        <option
          v-for="val in parsedType.enumValues"
          :key="val"
          :value="val"
        >
          {{ val }}
        </option>
      </select>
    </template>

    <!-- Date -->
    <template v-else-if="parsedType.category === 'date'">
      <input
        ref="inputRef"
        type="date"
        :value="localValue"
        class="cell-input select-text"
        @input="localValue = ($event.target as HTMLInputElement).value"
        @keydown="handleKeydown"
        @blur="handleBlur"
      />
      <button
        v-if="showNullToggle"
        class="null-toggle"
        :class="{ active: isNull }"
        title="Set to NULL"
        @mousedown.prevent="emit('set-null')"
      >
        N
      </button>
    </template>

    <!-- Datetime -->
    <template v-else-if="parsedType.category === 'datetime'">
      <input
        ref="inputRef"
        type="datetime-local"
        step="1"
        :value="datetimeValue"
        class="cell-input select-text"
        @input="datetimeValue = ($event.target as HTMLInputElement).value"
        @keydown="handleKeydown"
        @blur="handleBlur"
      />
      <button
        v-if="showNullToggle"
        class="null-toggle"
        :class="{ active: isNull }"
        title="Set to NULL"
        @mousedown.prevent="emit('set-null')"
      >
        N
      </button>
    </template>

    <!-- Time -->
    <template v-else-if="parsedType.category === 'time'">
      <input
        ref="inputRef"
        type="time"
        step="1"
        :value="localValue"
        class="cell-input select-text"
        @input="localValue = ($event.target as HTMLInputElement).value"
        @keydown="handleKeydown"
        @blur="handleBlur"
      />
      <button
        v-if="showNullToggle"
        class="null-toggle"
        :class="{ active: isNull }"
        title="Set to NULL"
        @mousedown.prevent="emit('set-null')"
      >
        N
      </button>
    </template>

    <!-- Integer -->
    <template v-else-if="parsedType.category === 'integer'">
      <input
        ref="inputRef"
        type="number"
        step="1"
        :value="localValue"
        class="cell-input select-text"
        @input="localValue = ($event.target as HTMLInputElement).value"
        @keydown="handleKeydown"
        @blur="handleBlur"
        @wheel.prevent
      />
      <button
        v-if="showNullToggle"
        class="null-toggle"
        :class="{ active: isNull }"
        title="Set to NULL"
        @mousedown.prevent="emit('set-null')"
      >
        N
      </button>
    </template>

    <!-- Decimal -->
    <template v-else-if="parsedType.category === 'decimal'">
      <input
        ref="inputRef"
        type="number"
        :step="numberStep"
        :value="localValue"
        class="cell-input select-text"
        @input="localValue = ($event.target as HTMLInputElement).value"
        @keydown="handleKeydown"
        @blur="handleBlur"
        @wheel.prevent
      />
      <button
        v-if="showNullToggle"
        class="null-toggle"
        :class="{ active: isNull }"
        title="Set to NULL"
        @mousedown.prevent="emit('set-null')"
      >
        N
      </button>
    </template>

    <!-- JSON: text input + expand button -->
    <template v-else-if="parsedType.category === 'json'">
      <input
        ref="inputRef"
        type="text"
        :value="localValue"
        class="cell-input select-text"
        @input="localValue = ($event.target as HTMLInputElement).value"
        @keydown="handleKeydown"
        @blur="handleBlur"
      />
      <button
        class="json-expand-btn"
        title="Open JSON editor"
        @mousedown.prevent="emit('open-json-modal')"
      >
        <Maximize2 class="w-3 h-3" />
      </button>
      <button
        v-if="showNullToggle"
        class="null-toggle"
        :class="{ active: isNull }"
        title="Set to NULL"
        @mousedown.prevent="emit('set-null')"
      >
        N
      </button>
    </template>

    <!-- UUID: monospace text input -->
    <template v-else-if="parsedType.category === 'uuid'">
      <input
        ref="inputRef"
        type="text"
        maxlength="36"
        :value="localValue"
        class="cell-input cell-uuid select-text"
        @input="localValue = ($event.target as HTMLInputElement).value"
        @keydown="handleKeydown"
        @blur="handleBlur"
      />
      <button
        v-if="showNullToggle"
        class="null-toggle"
        :class="{ active: isNull }"
        title="Set to NULL"
        @mousedown.prevent="emit('set-null')"
      >
        N
      </button>
    </template>

    <!-- Long text (>255 or unbounded): textarea -->
    <template v-else-if="isLongText">
      <textarea
        ref="inputRef"
        :value="localValue"
        class="cell-input cell-textarea select-text"
        rows="2"
        @input="localValue = ($event.target as HTMLTextAreaElement).value"
        @keydown="handleKeydown"
        @blur="handleBlur"
      />
      <div class="cell-editor-extras">
        <span v-if="charCount" class="char-counter">{{ charCount }}</span>
        <button
          v-if="showNullToggle"
          class="null-toggle"
          :class="{ active: isNull }"
          title="Set to NULL"
          @mousedown.prevent="emit('set-null')"
        >
          N
        </button>
      </div>
    </template>

    <!-- Text (≤255) / Unknown: text input -->
    <template v-else>
      <input
        ref="inputRef"
        type="text"
        :value="localValue"
        :maxlength="parsedType.maxLength"
        class="cell-input select-text"
        @input="localValue = ($event.target as HTMLInputElement).value"
        @keydown="handleKeydown"
        @blur="handleBlur"
      />
      <span v-if="charCount" class="char-counter">{{ charCount }}</span>
      <button
        v-if="showNullToggle"
        class="null-toggle"
        :class="{ active: isNull }"
        title="Set to NULL"
        @mousedown.prevent="emit('set-null')"
      >
        N
      </button>
    </template>
  </div>
</template>

<style scoped>
.cell-editor {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: -4px -4px;
}

.cell-input {
  flex: 1;
  min-width: 0;
  padding: 3px 6px;
  font-size: 12px;
  line-height: 1.4;
  font-family: inherit;
  color: var(--text-primary);
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
  border: none;
  border-radius: 3px;
  outline: none;
  box-shadow: 0 0 0 1.5px var(--edge-color);
}

.cell-input:focus {
  box-shadow: 0 0 0 1.5px var(--accent-color);
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
}

.cell-select {
  cursor: pointer;
  appearance: auto;
}

.cell-select option {
  background: var(--bg-primary);
  color: var(--text-primary);
}

.cell-textarea {
  resize: vertical;
  min-height: 28px;
  max-height: 120px;
}

.cell-uuid {
  font-family: 'Geist Mono', ui-monospace, monospace;
  letter-spacing: -0.02em;
}

.cell-readonly {
  font-size: 11px;
  color: var(--text-muted, rgba(255, 255, 255, 0.4));
  font-style: italic;
  padding: 3px 6px;
}

.cell-editor-extras {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.char-counter {
  font-size: 9px;
  color: rgba(255, 255, 255, 0.35);
  white-space: nowrap;
  flex-shrink: 0;
}

.null-toggle {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  font-weight: 700;
  border-radius: 3px;
  color: rgba(255, 255, 255, 0.4);
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  cursor: pointer;
  transition: all 0.1s;
}

.null-toggle:hover {
  color: rgba(255, 255, 255, 0.7);
  background: rgba(255, 255, 255, 0.12);
}

.null-toggle.active {
  color: var(--accent-color);
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
  border-color: color-mix(in srgb, var(--accent-color) 45%, transparent);
}

.json-expand-btn {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 3px;
  color: rgba(255, 255, 255, 0.4);
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  cursor: pointer;
  transition: all 0.1s;
}

.json-expand-btn:hover {
  color: var(--info-color);
  background: color-mix(in srgb, var(--info-color) 12%, transparent);
  border-color: color-mix(in srgb, var(--info-color) 45%, transparent);
}

/* Remove spinner arrows from number inputs */
.cell-input[type='number']::-webkit-inner-spin-button,
.cell-input[type='number']::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.cell-input[type='number'] {
  -moz-appearance: textfield;
}
</style>
