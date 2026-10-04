<script setup lang="ts">
import { ref, watch } from 'vue'
import BaseModal from '../UI/BaseModal.vue'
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
  <BaseModal :open="show" title="Edit JSON" size="lg" @close="emit('close')" @confirm="handleApply">
    <div class="flex h-full flex-col">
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

    </div>
    <template #footer>
      <button
        class="px-3 py-1 text-xs rounded theme-text-secondary hover:theme-bg-hover transition-colors"
        @click="emit('close')"
      >
        Cancel
      </button>
      <button
        class="px-3 py-1 text-xs rounded font-medium theme-accent-bg transition-colors"
        style="color: var(--accent-text)"
        @click="handleApply"
      >
        Apply <span class="ml-1 font-mono text-[10px] opacity-60">⌘↵</span>
      </button>
    </template>
  </BaseModal>
</template>
