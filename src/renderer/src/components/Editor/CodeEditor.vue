<script setup lang="ts">
import { ref, watch, onUnmounted, computed, shallowRef } from 'vue'
import { storeToRefs } from 'pinia'
import { VueMonacoEditor } from '@guolao/vue-monaco-editor'
import { useProjectStore } from '@renderer/stores/projectStore'
import { useSettingsStore } from '@renderer/stores/settingsStore'
import { useAutocomplete } from '@renderer/composables/useAutocomplete'
import { createPhpCompletionProvider } from './completionProvider'
import { createAIInlineCompletionProvider } from './aiCompletionProvider'
import { monacoThemes } from '@renderer/themes'
import { addEditorCommands } from '@renderer/utils/editorKeybindings'

const props = withDefaults(
  defineProps<{
    modelValue: string
    disabled?: boolean
    language?: string
  }>(),
  {
    language: 'php'
  }
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
  (e: 'execute'): void
  (e: 'save'): void
  (e: 'openFileSearch'): void
  (e: 'focusOutput'): void
  (e: 'focusEditor'): void
  (e: 'showShortcuts'): void
  (e: 'clearOutput'): void
  (e: 'clearAllPanels'): void
  (e: 'autoLayout'): void
}>()

const projectStore = useProjectStore()
const settingsStore = useSettingsStore()
const { settings } = storeToRefs(settingsStore)
const projectPath = computed(() => projectStore.activeProject?.path)
const {
  getClasses,
  getMethods,
  getFunctions,
  getFacades,
  getEloquentMethods,
  getModelProperties,
  loadClasses
} = useAutocomplete(() => projectPath.value)

const editorRef = shallowRef<any>(null)
const monacoRef = shallowRef<any>(null)
let completionProviderDisposable: any = null
let aiInlineProviderDisposables: any[] = []
let providerRegistered = false

// Font family CSS stacks with fallbacks
const fontStacks: Record<string, string> = {
  Menlo: "'Menlo', Monaco, 'Courier New', monospace",
  'SF Mono': "'SF Mono', Menlo, Monaco, monospace",
  Monaco: "'Monaco', Menlo, 'Courier New', monospace",
  'Geist Mono': "'Geist Mono', Menlo, Monaco, monospace",
  'Fira Code': "'Fira Code', Menlo, Monaco, monospace",
  'JetBrains Mono': "'JetBrains Mono', Menlo, Monaco, monospace"
}

function getFontStack(fontFamily: string): string {
  return fontStacks[fontFamily] || fontStacks['Menlo']
}

// Local value for the editor
const localValue = ref(props.modelValue)

// Sync local value with prop
watch(
  () => props.modelValue,
  (newValue) => {
    if (localValue.value !== newValue) {
      localValue.value = newValue
    }
  }
)

// Reactive editor options based on settings
const editorOptions = computed(() => ({
  fontSize: settings.value.editorFontSize,
  lineHeight: settings.value.editorLineHeight,
  fontFamily: getFontStack(settings.value.editorFontFamily),
  readOnly: props.disabled,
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

// Computed theme name based on settings
const editorTheme = computed(() =>
  settings.value.theme === 'light' ? 'tinker-light' : 'tinker-dark'
)

// Define custom PHP themes from imported theme files
function defineCustomThemes(monaco: any) {
  monaco.editor.defineTheme('tinker-dark', monacoThemes.dark)
  monaco.editor.defineTheme('tinker-light', monacoThemes.light)
}

// Register completion provider BEFORE the editor mounts
function handleBeforeMount(monaco: any) {
  monacoRef.value = monaco

  // Define custom themes (both dark and light)
  defineCustomThemes(monaco)

  // Configure PHP to not require opening tag
  monaco.languages.setLanguageConfiguration('php', {
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
      { open: "'", close: "'" }
    ]
  })

  // Set PHP monarch tokenizer to handle code without <?php tag
  monaco.languages.setMonarchTokensProvider('php', {
    defaultToken: '',
    tokenPostfix: '.php',

    keywords: [
      'abstract',
      'and',
      'array',
      'as',
      'break',
      'callable',
      'case',
      'catch',
      'class',
      'clone',
      'const',
      'continue',
      'declare',
      'default',
      'do',
      'else',
      'elseif',
      'enddeclare',
      'endfor',
      'endforeach',
      'endif',
      'endswitch',
      'endwhile',
      'extends',
      'false',
      'final',
      'finally',
      'fn',
      'for',
      'foreach',
      'function',
      'global',
      'goto',
      'if',
      'implements',
      'include',
      'include_once',
      'instanceof',
      'insteadof',
      'interface',
      'isset',
      'list',
      'match',
      'namespace',
      'new',
      'null',
      'or',
      'print',
      'private',
      'protected',
      'public',
      'readonly',
      'require',
      'require_once',
      'return',
      'static',
      'switch',
      'throw',
      'trait',
      'true',
      'try',
      'unset',
      'use',
      'var',
      'while',
      'xor',
      'yield',
      'echo'
    ],

    typeKeywords: [
      'int',
      'float',
      'bool',
      'string',
      'void',
      'array',
      'object',
      'mixed',
      'never',
      'iterable',
      'self',
      'parent'
    ],

    operators: [
      '=>',
      '??',
      '?:',
      '||',
      '&&',
      '|',
      '^',
      '&',
      '==',
      '===',
      '!=',
      '!==',
      '<=>',
      '<',
      '>',
      '<=',
      '>=',
      '<<',
      '>>',
      '+',
      '-',
      '*',
      '/',
      '%',
      '**',
      '!',
      '~',
      '++',
      '--',
      '@',
      '->',
      '?->',
      '::',
      '=',
      '+=',
      '-=',
      '*=',
      '/=',
      '%=',
      '**=',
      '.=',
      '&=',
      '|=',
      '^=',
      '<<=',
      '>>=',
      '??='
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
        [
          /(new|instanceof|extends|implements)(\s+)([A-Z][a-zA-Z0-9_\\]*)/,
          ['keyword', 'white', 'type.identifier']
        ],

        // Function calls
        [/([a-zA-Z_]\w*)(\s*)(\()/, ['function', 'white', 'delimiter.parenthesis']],

        // Keywords and identifiers
        [
          /[a-zA-Z_]\w*/,
          {
            cases: {
              '@keywords': 'keyword',
              '@typeKeywords': 'type',
              '@default': 'identifier'
            }
          }
        ],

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
        [
          /@symbols/,
          {
            cases: {
              '@operators': 'operator',
              '@default': ''
            }
          }
        ]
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
      ]
    }
  })

  // Only register once globally
  if (providerRegistered) return
  providerRegistered = true

  console.log('[CodeEditor] beforeMount - registering completion provider')

  try {
    const provider = createPhpCompletionProvider(
      getClasses,
      getMethods,
      getFunctions,
      getFacades,
      getEloquentMethods,
      getModelProperties,
      monaco
    )

    // Register for 'php' language globally before editor is created
    completionProviderDisposable = monaco.languages.registerCompletionItemProvider('php', provider)
    console.log('[CodeEditor] Completion provider registered for php language')
  } catch (e) {
    console.error('[CodeEditor] Failed to register completion provider:', e)
  }

  // Register AI inline completion provider for all supported languages
  try {
    const getAutocompleteSettings = () => settingsStore.settings.ai?.autocomplete
    const getProvider = () => settingsStore.settings.ai?.provider

    const aiInlineProvider = createAIInlineCompletionProvider(monaco, {
      getSettings: getAutocompleteSettings,
      getProvider: getProvider
    })

    // Languages to support AI autocomplete
    const languages = ['php', 'typescript', 'javascript', 'vue', 'html', 'css', 'json']

    languages.forEach((lang) => {
      try {
        const inlineDisposable = monaco.languages.registerInlineCompletionsProvider(
          lang,
          aiInlineProvider
        )
        aiInlineProviderDisposables.push(inlineDisposable)
      } catch (e) {
        console.warn(`[CodeEditor] Failed to register AI provider for ${lang}:`, e)
      }
    })

    console.log('[CodeEditor] AI inline completion provider registered for:', languages.join(', '))
  } catch (e) {
    console.error('[CodeEditor] Failed to register AI completion providers:', e)
  }
}

function handleEditorMount(editor: any, monaco: any) {
  editorRef.value = editor
  monacoRef.value = monaco

  const { KeyMod, KeyCode } = monaco

  // Scoped to this editor: Monaco would otherwise share them with every editor on the page
  addEditorCommands(editor, [
    // Cmd+Enter - execute
    [KeyMod.CtrlCmd | KeyCode.Enter, () => emit('execute')],
    // Cmd+S - save
    [KeyMod.CtrlCmd | KeyCode.KeyS, () => emit('save')],
    // Cmd+E (Monaco's "Find with Selection") - restore previous file
    [KeyMod.CtrlCmd | KeyCode.KeyE, () => emit('focusEditor')],
    // Cmd+T - focus output panel
    [KeyMod.CtrlCmd | KeyCode.KeyT, () => emit('focusOutput')],
    // Cmd+I - show keyboard shortcuts
    [KeyMod.CtrlCmd | KeyCode.KeyI, () => emit('showShortcuts')],
    // Cmd+K - clear output
    [KeyMod.CtrlCmd | KeyCode.KeyK, () => emit('clearOutput')],
    // Cmd+Shift+K - clear all panels
    [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyK, () => emit('clearAllPanels')],
    // Cmd+Shift+F (Monaco's default: format document) - open project file search
    [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyF, () => emit('openFileSearch')],
    // Cmd+Shift+A - auto layout panels
    [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyA, () => emit('autoLayout')],
    // Cmd+/ - toggle line comment (uses Monaco's built-in action)
    [KeyMod.CtrlCmd | KeyCode.Slash, () => editor.getAction('editor.action.commentLine')?.run()]
  ])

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
  // The markers of the last run no longer apply once the code changes
  setRunMarkers([])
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

  // Clean up AI inline completion providers
  aiInlineProviderDisposables.forEach((d) => {
    try {
      d.dispose()
    } catch (e) {
      // Ignore disposal errors
    }
  })
  aiInlineProviderDisposables = []
})

// Reload classes when project changes
watch(projectPath, () => {
  if (projectPath.value) {
    loadClasses().catch(console.error)
  }
})

// Update editor when font settings change - using storeToRefs for proper reactivity
watch(
  settings,
  (newSettings) => {
    if (editorRef.value && newSettings) {
      editorRef.value.updateOptions({
        fontSize: newSettings.editorFontSize,
        fontFamily: getFontStack(newSettings.editorFontFamily),
        lineHeight: newSettings.editorLineHeight
      })
    }
  },
  { deep: true }
)

// Update editor theme when theme setting changes
watch(
  () => settings.value.theme,
  (theme) => {
    if (monacoRef.value) {
      monacoRef.value.editor.setTheme(theme === 'light' ? 'tinker-light' : 'tinker-dark')
    }
  }
)

// Expose focus method
function focus() {
  editorRef.value?.focus()
}

const MARKER_OWNER = 'laradebug-run'

export interface RunMarker {
  line: number
  message: string
  severity: 'error' | 'warning'
}

// Squiggles on the lines a run failed or warned on; an empty list clears them
function setRunMarkers(markers: RunMarker[]): void {
  const editor = editorRef.value
  const monaco = monacoRef.value
  const model = editor?.getModel()
  if (!editor || !monaco || !model) return
  const lineCount = model.getLineCount()
  monaco.editor.setModelMarkers(
    model,
    MARKER_OWNER,
    markers
      .filter((marker) => marker.line >= 1 && marker.line <= lineCount)
      .map((marker) => ({
        severity:
          marker.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        message: marker.message,
        startLineNumber: marker.line,
        startColumn: 1,
        endLineNumber: marker.line,
        endColumn: model.getLineMaxColumn(marker.line)
      }))
  )
}

// Shows one line and selects it — the trail's `line N` chips land here
function revealLine(line: number): void {
  const editor = editorRef.value
  if (!editor) return
  editor.revealLineInCenter(line)
  editor.setSelection({
    startLineNumber: line,
    startColumn: 1,
    endLineNumber: line + 1,
    endColumn: 1
  })
  editor.focus()
}

defineExpose({ focus, setRunMarkers, revealLine })
</script>

<template>
  <div class="code-editor no-drag">
    <VueMonacoEditor
      v-model:value="localValue"
      :language="props.language"
      :theme="editorTheme"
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

/* Theme-aware backgrounds using CSS variables */
.code-editor :deep(.monaco-editor .margin) {
  background: var(--bg-secondary) !important;
}

.code-editor :deep(.monaco-editor .monaco-editor-background) {
  background: var(--bg-secondary) !important;
}
</style>
