<script setup lang="ts">
import { ref, computed } from 'vue'
import { X } from 'lucide-vue-next'

const props = defineProps<{
  modelValue: string[]
  placeholder?: string
  suggestions?: string[]
}>()

const emit = defineEmits<{
  'update:modelValue': [tags: string[]]
}>()

const inputValue = ref('')
const inputRef = ref<HTMLInputElement | null>(null)
const showSuggestions = ref(false)

const filteredSuggestions = computed(() => {
  if (!props.suggestions || !inputValue.value.trim()) return []
  const search = inputValue.value.toLowerCase().trim()
  return props.suggestions
    .filter(tag =>
      tag.toLowerCase().includes(search) &&
      !props.modelValue.includes(tag)
    )
    .slice(0, 5)
})

function addTag(tag: string) {
  const trimmed = tag.trim().toLowerCase()
  if (trimmed && !props.modelValue.includes(trimmed)) {
    emit('update:modelValue', [...props.modelValue, trimmed])
  }
  inputValue.value = ''
  showSuggestions.value = false
}

function removeTag(tag: string) {
  emit('update:modelValue', props.modelValue.filter(t => t !== tag))
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault()
    if (inputValue.value.trim()) {
      addTag(inputValue.value)
    }
  } else if (e.key === 'Backspace' && !inputValue.value && props.modelValue.length > 0) {
    removeTag(props.modelValue[props.modelValue.length - 1])
  } else if (e.key === 'Escape') {
    showSuggestions.value = false
  }
}

function handleInput() {
  showSuggestions.value = true
}

function handleBlur() {
  // Delay to allow click on suggestion
  setTimeout(() => {
    showSuggestions.value = false
    if (inputValue.value.trim()) {
      addTag(inputValue.value)
    }
  }, 150)
}

function focusInput() {
  inputRef.value?.focus()
}
</script>

<template>
  <div
    class="flex flex-wrap items-center gap-1.5 px-3 py-2 min-h-[38px] bg-zinc-950 border border-zinc-700 rounded-md focus-within:border-amber-400 transition-colors cursor-text"
    @click="focusInput"
  >
    <!-- Tags -->
    <span
      v-for="tag in modelValue"
      :key="tag"
      class="inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded-full bg-amber-400/20 text-amber-400"
    >
      {{ tag }}
      <button
        type="button"
        class="w-3.5 h-3.5 flex items-center justify-center rounded-full hover:bg-amber-400/30 transition-colors"
        @click.stop="removeTag(tag)"
      >
        <X class="w-2.5 h-2.5" />
      </button>
    </span>

    <!-- Input -->
    <div class="relative flex-1 min-w-[100px]">
      <input
        ref="inputRef"
        v-model="inputValue"
        type="text"
        :placeholder="modelValue.length === 0 ? placeholder : ''"
        class="tag-input-field"
        @keydown="handleKeydown"
        @input="handleInput"
        @blur="handleBlur"
        @focus="showSuggestions = true"
      />

      <!-- Suggestions dropdown -->
      <div
        v-if="showSuggestions && filteredSuggestions.length > 0"
        class="absolute left-0 top-full mt-1 w-48 py-1 bg-zinc-800 border border-zinc-700 rounded-md shadow-lg z-10"
      >
        <button
          v-for="suggestion in filteredSuggestions"
          :key="suggestion"
          type="button"
          class="w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-700 transition-colors"
          @mousedown.prevent="addTag(suggestion)"
        >
          {{ suggestion }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tag-input-field {
  width: 100%;
  background: transparent;
  border: none !important;
  padding: 0 !important;
  margin: 0;
  font-size: 0.875rem;
  color: #e4e4e7;
  outline: none !important;
}

.tag-input-field::placeholder {
  color: #71717a;
}

.tag-input-field:focus {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
}
</style>
