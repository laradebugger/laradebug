<script setup lang="ts">
import { ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { VueMonacoEditor } from '@guolao/vue-monaco-editor'

const props = defineProps<{
  show: boolean
  modelValue: string
}>()

const emit = defineEmits<{
  close: []
  apply: [value: string]
}>()

const editorValue = ref('')

function prettyPrint(value: string): string {
  try {
    return JSON.stringify(JSON.parse(value), null, 2)
  } catch {
    return value
  }
}

function minify(value: string): string {
  try {
    return JSON.stringify(JSON.parse(value))
  } catch {
    return value
  }
}

function handleApply() {
  emit('apply', minify(editorValue.value))
  emit('close')
}

watch(
  () => props.show,
  (show) => {
    if (show) {
      editorValue.value = prettyPrint(props.modelValue)
    }
  }
)
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show"
        class="fixed inset-0 z-50 flex items-center justify-center p-4"
        @click.self="emit('close')"
      >
        <!-- Backdrop -->
        <div class="absolute inset-0 bg-black/60" />

        <!-- Modal -->
        <div
          class="relative w-full max-w-2xl h-[60vh] flex flex-col theme-bg-primary rounded-xl shadow-2xl border theme-border overflow-hidden"
        >
          <!-- Header -->
          <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
            <h2 class="text-sm font-semibold theme-text-primary">JSON Editor</h2>
            <button
              class="p-1 rounded theme-text-secondary hover:theme-bg-hover"
              @click="emit('close')"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- Editor -->
          <div class="flex-1 min-h-0">
            <VueMonacoEditor
              v-model:value="editorValue"
              language="json"
              :options="{
                minimap: { enabled: false },
                fontSize: 13,
                lineNumbers: 'on',
                scrollBeyondLastLine: false,
                automaticLayout: true,
                tabSize: 2,
                wordWrap: 'on',
                formatOnPaste: true
              }"
              theme="vs-dark"
            />
          </div>

          <!-- Footer -->
          <div class="flex items-center justify-end gap-2 px-4 py-3 border-t theme-border">
            <button
              class="px-3 py-1.5 text-xs rounded theme-text-secondary hover:theme-bg-hover transition-colors"
              @click="emit('close')"
            >
              Cancel
            </button>
            <button
              class="px-3 py-1.5 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white transition-colors"
              @click="handleApply"
            >
              Apply
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-active .relative,
.modal-leave-active .relative {
  transition: transform 0.2s ease;
}

.modal-enter-from .relative,
.modal-leave-to .relative {
  transform: scale(0.95);
}
</style>
