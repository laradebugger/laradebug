<script setup lang="ts">
import { ref, watch, onUnmounted, computed, shallowRef } from 'vue'
import { VueMonacoEditor } from '@guolao/vue-monaco-editor'
import { useProjectStore } from '../../stores/projectStore'
import { useAutocomplete } from '../../composables/useAutocomplete'
import { createPhpCompletionProvider } from './completionProvider'

const props = defineProps<{
  modelValue: string
  disabled?: boolean
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
  (e: 'execute'): void
}>()

const projectStore = useProjectStore()
const projectPath = computed(() => projectStore.activeProject?.path)
const { getClasses, getMethods, getFunctions, getFacades, getEloquentMethods, loadClasses } = useAutocomplete(() => projectPath.value)

const editorRef = shallowRef<any>(null)
const monacoRef = shallowRef<any>(null)
let completionProviderDisposable: any = null
let providerRegistered = false

// Local value for the editor
const localValue = ref(props.modelValue)

// Sync local value with prop
watch(() => props.modelValue, (newValue) => {
  if (localValue.value !== newValue) {
    localValue.value = newValue
  }
})

const editorOptions = {
  fontSize: 14,
  fontFamily: "'SF Mono', 'Fira Code', 'JetBrains Mono', Menlo, Monaco, monospace",
  lineNumbers: 'on' as const,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  automaticLayout: true,
  tabSize: 4,
  insertSpaces: true,
  wordWrap: 'on' as const,
  padding: { top: 12, bottom: 12 },
  renderLineHighlight: 'line' as const,
  cursorBlinking: 'smooth' as const,
  smoothScrolling: true,
  bracketPairColorization: { enabled: true },
  // Disable inlay hints to prevent error messages
  inlayHints: { enabled: 'off' as const },
  suggest: {
    showKeywords: true,
    showSnippets: true,
    showClasses: true,
    showFunctions: true,
    showMethods: true
  },
  quickSuggestions: {
    other: true,
    comments: false,
    strings: true
  }
}

// Register completion provider BEFORE the editor mounts
function handleBeforeMount(monaco: any) {
  monacoRef.value = monaco

  // Only register once globally
  if (providerRegistered) return
  providerRegistered = true

  console.log('[CodeEditor] beforeMount - registering completion provider')

  try {
    const provider = createPhpCompletionProvider(getClasses, getMethods, getFunctions, getFacades, getEloquentMethods, monaco)

    // Register for 'php' language globally before editor is created
    completionProviderDisposable = monaco.languages.registerCompletionItemProvider(
      'php',
      provider
    )
    console.log('[CodeEditor] Completion provider registered for php language')
  } catch (e) {
    console.error('[CodeEditor] Failed to register completion provider:', e)
  }
}

function handleEditorMount(editor: any, monaco: any) {
  editorRef.value = editor
  monacoRef.value = monaco

  // Add Cmd+Enter shortcut to execute
  editor.addCommand(
    monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
    () => {
      emit('execute')
    }
  )

  // Log model information for debugging
  const model = editor.getModel()
  console.log('[CodeEditor] Model URI:', model?.uri?.toString())
  console.log('[CodeEditor] Model language:', model?.getLanguageId())

  // Load classes for autocomplete (don't block on errors)
  if (projectPath.value) {
    loadClasses().catch(console.error)
  }

  // Focus the editor
  setTimeout(() => {
    editor.focus()
  }, 100)
}

function handleChange(value: string | undefined) {
  const newValue = value || ''
  localValue.value = newValue
  emit('update:modelValue', newValue)
}

// Clean up on unmount
onUnmounted(() => {
  if (completionProviderDisposable) {
    try {
      completionProviderDisposable.dispose()
    } catch (e) {
      // Ignore disposal errors
    }
  }
})

// Reload classes when project changes
watch(projectPath, () => {
  if (projectPath.value) {
    loadClasses().catch(console.error)
  }
})
</script>

<template>
  <div class="code-editor no-drag">
    <VueMonacoEditor
      v-model:value="localValue"
      language="php"
      theme="vs-dark"
      :options="editorOptions"
      @beforeMount="handleBeforeMount"
      @mount="handleEditorMount"
      @change="handleChange"
    />
  </div>
</template>

<style scoped>
.code-editor {
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.code-editor :deep(.monaco-editor) {
  padding-top: 0;
}

.code-editor :deep(.monaco-editor .margin) {
  background: #18181b !important;
}

.code-editor :deep(.monaco-editor .monaco-editor-background) {
  background: #18181b !important;
}
</style>
