<script setup lang="ts">
import { ref, watch, onUnmounted, computed, shallowRef } from 'vue'
import { VueMonacoEditor } from '@guolao/vue-monaco-editor'
import { useProjectStore } from '../../stores/projectStore'
import { useSettingsStore } from '../../stores/settingsStore'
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
const settingsStore = useSettingsStore()
const projectPath = computed(() => projectStore.activeProject?.path)
const { getClasses, getMethods, getFunctions, getFacades, getEloquentMethods, getModelProperties, loadClasses } = useAutocomplete(() => projectPath.value)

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

// Reactive editor options based on settings
const editorOptions = computed(() => ({
  fontSize: settingsStore.editorFontSize,
  lineHeight: settingsStore.editorLineHeight,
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
}))

// Define custom PHP dark theme
function defineCustomTheme(monaco: any) {
  monaco.editor.defineTheme('tinker-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      // Comments - gray/muted italic
      { token: 'comment.php', foreground: '6b7280', fontStyle: 'italic' },

      // Variables - pink/coral (like $user, $wasAdded)
      { token: 'variable.php', foreground: 'f87171' },  // red-400

      // Classes/Types - sky blue (like User, Mail, Foobar)
      { token: 'type.identifier.php', foreground: '38bdf8' },  // sky-400
      { token: 'type.php', foreground: '38bdf8' },

      // Default identifiers - light gray
      { token: 'identifier.php', foreground: 'e4e4e7' },

      // Function calls - orange
      { token: 'function.php', foreground: 'fb923c' },  // orange-400

      // Keywords - purple (like new, class, function)
      { token: 'keyword.php', foreground: 'c084fc' },  // purple-400

      // Numbers - amber
      { token: 'number.php', foreground: 'fbbf24' },  // amber-400
      { token: 'number.float.php', foreground: 'fbbf24' },
      { token: 'number.hex.php', foreground: 'fbbf24' },
      { token: 'number.binary.php', foreground: 'fbbf24' },
      { token: 'number.octal.php', foreground: 'fbbf24' },

      // Strings - green
      { token: 'string.php', foreground: '4ade80' },  // green-400
      { token: 'string.escape.php', foreground: '86efac' },  // green-300

      // Operators - light gray
      { token: 'operator.php', foreground: 'a1a1aa' },  // zinc-400

      // Delimiters - subtle gray
      { token: 'delimiter.php', foreground: '71717a' },  // zinc-500
      { token: 'delimiter.parenthesis.php', foreground: '71717a' },
    ],
    colors: {
      'editor.background': '#18181b',
      'editor.foreground': '#e4e4e7',
      'editor.lineHighlightBackground': '#27272a',
      'editor.selectionBackground': '#3f3f46',
      'editor.inactiveSelectionBackground': '#3f3f4680',
      'editorLineNumber.foreground': '#52525b',
      'editorLineNumber.activeForeground': '#a1a1aa',
      'editorCursor.foreground': '#fbbf24',
      'editorWhitespace.foreground': '#3f3f46',
      'editorIndentGuide.background': '#27272a',
      'editorIndentGuide.activeBackground': '#3f3f46',
      'editor.wordHighlightBackground': '#3f3f4680',
      'editor.wordHighlightStrongBackground': '#52525b80',
      'editorBracketMatch.background': '#3f3f46',
      'editorBracketMatch.border': '#fbbf24',
    }
  })
}

// Register completion provider BEFORE the editor mounts
function handleBeforeMount(monaco: any) {
  monacoRef.value = monaco

  // Define custom theme
  defineCustomTheme(monaco)

  // Configure PHP to not require opening tag
  monaco.languages.setLanguageConfiguration('php', {
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
  })

  // Set PHP monarch tokenizer to handle code without <?php tag
  monaco.languages.setMonarchTokensProvider('php', {
    defaultToken: '',
    tokenPostfix: '.php',

    keywords: [
      'abstract', 'and', 'array', 'as', 'break', 'callable', 'case', 'catch',
      'class', 'clone', 'const', 'continue', 'declare', 'default', 'do', 'else',
      'elseif', 'enddeclare', 'endfor', 'endforeach', 'endif', 'endswitch',
      'endwhile', 'extends', 'false', 'final', 'finally', 'fn', 'for', 'foreach',
      'function', 'global', 'goto', 'if', 'implements', 'include', 'include_once',
      'instanceof', 'insteadof', 'interface', 'isset', 'list', 'match', 'namespace',
      'new', 'null', 'or', 'print', 'private', 'protected', 'public', 'readonly',
      'require', 'require_once', 'return', 'static', 'switch', 'throw', 'trait',
      'true', 'try', 'unset', 'use', 'var', 'while', 'xor', 'yield', 'echo',
    ],

    typeKeywords: [
      'int', 'float', 'bool', 'string', 'void', 'array', 'object', 'mixed',
      'never', 'iterable', 'self', 'parent',
    ],

    operators: [
      '=>', '??', '?:', '||', '&&', '|', '^', '&', '==', '===', '!=', '!==',
      '<=>', '<', '>', '<=', '>=', '<<', '>>', '+', '-', '*', '/', '%', '**',
      '!', '~', '++', '--', '@', '->', '?->', '::', '=', '+=', '-=', '*=',
      '/=', '%=', '**=', '.=', '&=', '|=', '^=', '<<=', '>>=', '??=',
    ],

    symbols: /[=><!~?:&|+\-*\/\^%@]+/,
    escapes: /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})/,

    tokenizer: {
      root: [
        // Whitespace
        [/\s+/, 'white'],

        // Comments
        [/\/\/.*$/, 'comment'],
        [/#.*$/, 'comment'],
        [/\/\*/, 'comment', '@comment'],

        // Variables
        [/\$[a-zA-Z_]\w*/, 'variable'],

        // Class names after new, instanceof, extends, implements, ::
        [/([A-Z][a-zA-Z0-9_]*)(::)/, ['type.identifier', 'delimiter']],
        [/(new|instanceof|extends|implements)(\s+)([A-Z][a-zA-Z0-9_\\]*)/, ['keyword', 'white', 'type.identifier']],

        // Function calls
        [/([a-zA-Z_]\w*)(\s*)(\()/, ['function', 'white', 'delimiter.parenthesis']],

        // Keywords and identifiers
        [/[a-zA-Z_]\w*/, {
          cases: {
            '@keywords': 'keyword',
            '@typeKeywords': 'type',
            '@default': 'identifier'
          }
        }],

        // Numbers
        [/\d*\.\d+([eE][\-+]?\d+)?/, 'number.float'],
        [/0[xX][0-9a-fA-F]+/, 'number.hex'],
        [/0[bB][01]+/, 'number.binary'],
        [/0[oO][0-7]+/, 'number.octal'],
        [/\d+/, 'number'],

        // Strings
        [/"/, 'string', '@string_double'],
        [/'/, 'string', '@string_single'],

        // Delimiters
        [/[{}()\[\]]/, '@brackets'],
        [/[;,.]/, 'delimiter'],

        // Operators
        [/@symbols/, {
          cases: {
            '@operators': 'operator',
            '@default': ''
          }
        }],
      ],

      comment: [
        [/[^\/*]+/, 'comment'],
        [/\*\//, 'comment', '@pop'],
        [/[\/*]/, 'comment']
      ],

      string_double: [
        [/[^\\"$]+/, 'string'],
        [/@escapes/, 'string.escape'],
        [/\\./, 'string.escape.invalid'],
        [/\$[a-zA-Z_]\w*/, 'variable'],
        [/"/, 'string', '@pop']
      ],

      string_single: [
        [/[^\\']+/, 'string'],
        [/@escapes/, 'string.escape'],
        [/\\./, 'string.escape.invalid'],
        [/'/, 'string', '@pop']
      ],
    }
  })

  // Only register once globally
  if (providerRegistered) return
  providerRegistered = true

  console.log('[CodeEditor] beforeMount - registering completion provider')

  try {
    const provider = createPhpCompletionProvider(getClasses, getMethods, getFunctions, getFacades, getEloquentMethods, getModelProperties, monaco)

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

  // Debug: Log tokens when content changes
  editor.onDidChangeModelContent(() => {
    const model = editor.getModel()
    if (model) {
      const tokens = monaco.editor.tokenize(model.getValue(), 'php')
      // Flatten and show token types with their text positions
      tokens.forEach((lineTokens: any[], lineIndex: number) => {
        const lineContent = model.getLineContent(lineIndex + 1)
        lineTokens.forEach((token: any, i: number) => {
          const nextOffset = lineTokens[i + 1]?.offset ?? lineContent.length
          const text = lineContent.substring(token.offset, nextOffset)
          console.log(`[Token] Line ${lineIndex + 1}: "${text}" -> ${token.type}`)
        })
      })
    }
  })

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

// Update editor when font settings change
watch(
  () => [settingsStore.editorFontSize, settingsStore.editorLineHeight],
  ([fontSize, lineHeight]) => {
    if (editorRef.value) {
      editorRef.value.updateOptions({
        fontSize,
        lineHeight
      })
    }
  }
)
</script>

<template>
  <div class="code-editor no-drag">
    <VueMonacoEditor
      v-model:value="localValue"
      language="php"
      theme="tinker-dark"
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
