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
import { addEditorCommands, scratchEditorCommands } from '@renderer/utils/editorKeybindings'
import { runLineDecorations, type RunMarker } from '@renderer/utils/runMarkers'
import { hoverLineDecorations, statementAt } from '@renderer/utils/hoverTrace'
import { insertPlacement } from '@renderer/utils/insertPlacement'
import { fieldRanges } from '@renderer/utils/snippetDecorations'
import { nextFieldNumber } from '@shared/snippets'
import { placeSnippet } from '@renderer/utils/placeSnippet'
import { useMosaicStore } from '@renderer/stores/mosaicStore'
import { useUIStore } from '@renderer/stores/uiStore'

const props = withDefaults(
  defineProps<{
    modelValue: string
    disabled?: boolean
    language?: string
    /** The lines the last run reported something on; a mouse line resolves to one of them */
    originLines?: number[]
    /** The Tinker editor publishes its selection for the assistant's Selection chip; a file tab never does */
    publishSelection?: boolean
    /** Snippet fields (${1:x}) are highlighted, and ⌥⌘F turns a selection into one */
    fields?: boolean
  }>(),
  {
    language: 'php',
    originLines: () => []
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
  (e: 'commandPalette'): void
  (e: 'clearOutput'): void
  (e: 'clearAllPanels'): void
  (e: 'autoLayout'): void
}>()

const projectStore = useProjectStore()
const settingsStore = useSettingsStore()
const mosaicStore = useMosaicStore()
const uiStore = useUIStore()
let selectionTimer: ReturnType<typeof setTimeout> | null = null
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

// The editor follows the theme that paints (System resolves to dark or light)
const editorTheme = computed(() =>
  settingsStore.resolvedTheme === 'light' ? 'tinker-light' : 'tinker-dark'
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

  // Scoped to this editor: Monaco would otherwise share them with every editor on the page
  addEditorCommands(
    editor,
    scratchEditorCommands(monaco, {
      execute: () => emit('execute'),
      save: () => emit('save'),
      focusEditor: () => emit('focusEditor'),
      focusOutput: () => emit('focusOutput'),
      showShortcuts: () => emit('showShortcuts'),
      commandPalette: () => emit('commandPalette'),
      clearOutput: () => emit('clearOutput'),
      clearAllPanels: () => emit('clearAllPanels'),
      openFileSearch: () => emit('openFileSearch'),
      autoLayout: () => emit('autoLayout'),
      commentLine: () => editor.getAction('editor.action.commentLine')?.run(),
      ...(props.fields ? { makeField } : {})
    })
  )

  // Snippet fields light up as they are typed
  if (props.fields) {
    paintFields()
    editor.onDidChangeModelContent(() => paintFields())
  }

  // The hover trail from the code: the statement under the mouse lights its result, queries and requests
  editor.onMouseMove((e: any) => hoverStatementAt(e.target?.position?.lineNumber ?? null))
  editor.onMouseLeave(() => hoverStatementAt(null))

  // The selection, for the assistant's Selection chip: the lines the user means — the Tinker
  // code only, never a file tab's (its lines are not the code, and .env is not the model's)
  if (props.publishSelection)
    editor.onDidChangeCursorSelection(() => {
      if (selectionTimer) clearTimeout(selectionTimer)
      selectionTimer = setTimeout(() => {
        const sel = editor.getSelection()
        const m = editor.getModel()
        if (!sel || !m || sel.isEmpty()) return uiStore.setSelection(null)
        uiStore.setSelection({
          text: m.getValueInRange(sel),
          from: sel.startLineNumber,
          // a selection that ends at column 1 of the next line does not include that line
          to:
            sel.endColumn === 1 && sel.endLineNumber > sel.startLineNumber
              ? sel.endLineNumber - 1
              : sel.endLineNumber
        })
      }, 120)
    })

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
  // The markers and the hover trail of the last run no longer apply once the code changes
  setRunMarkers([])
  hoverStale = true
  hoverStatementAt(null)
  hoverDecorations?.clear()
  emit('update:modelValue', newValue)
}

// Clean up on unmount
onUnmounted(() => {
  // No editor, no selection
  if (selectionTimer) clearTimeout(selectionTimer)
  if (props.publishSelection) uiStore.setSelection(null)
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
export type { RunMarker } from '@renderer/utils/runMarkers'

// The lines a run failed or warned on: Monaco markers for the message, decorations for the look
// (orange or red line number, wavy underline); an empty list clears both
let runDecorations: { clear(): void } | null = null
function setRunMarkers(markers: RunMarker[]): void {
  const editor = editorRef.value
  const monaco = monacoRef.value
  const model = editor?.getModel()
  if (!editor || !monaco || !model) return
  const lineCount = model.getLineCount()
  runDecorations?.clear()
  runDecorations = editor.createDecorationsCollection(runLineDecorations(markers, lineCount))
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

// The hover trail, both ways. A hovered result, query or request tints the line of the statement it
// came from; the statement under the mouse sets the same hover (by line) for the panels to light.
// Neither scrolls, selects or focuses — only a click on a chip does (revealLine). Stale after an edit
// until the next run moves the lines.
let hoverDecorations: { clear(): void } | null = null
let ownHover: number | null = null
let hoverStale = false
watch(
  () => props.originLines,
  () => (hoverStale = false)
)
watch(
  () => mosaicStore.hover,
  (hover) => {
    hoverDecorations?.clear()
    hoverDecorations = null
    const editor = editorRef.value
    const model = editor?.getModel()
    if (!editor || !model || !hover || hover.line === ownHover || hoverStale) return
    hoverDecorations = editor.createDecorationsCollection(
      hoverLineDecorations(hover.line, model.getLineCount())
    )
  }
)
function hoverStatementAt(mouseLine: number | null): void {
  const model = editorRef.value?.getModel()
  let statement: number | null = null
  if (model && mouseLine !== null && !hoverStale && model.getLineContent(mouseLine).trim()) {
    statement = statementAt(mouseLine, props.originLines)
  }
  if (statement === ownHover) return
  ownHover = statement
  mosaicStore.setHover(statement === null ? null : { line: statement, block: null })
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

// Insert from an answer: in place of a selection, at the cursor on a line boundary, or on its own
// line below a statement the cursor is inside — then the editor has focus. False when the editor is
// not ready to take it (just remounted), so the caller can fall back to the session's code.
function insertText(code: string): boolean {
  const editor = editorRef.value
  const model = editor?.getModel()
  const selection = editor?.getSelection()
  if (!editor || !model || !selection) return false
  const line = selection.positionLineNumber
  const placement = insertPlacement(
    {
      hasSelection: !selection.isEmpty(),
      column: selection.positionColumn,
      lineLength: model.getLineLength(line)
    },
    code
  )
  const range =
    placement.where === 'lineEnd'
      ? new monacoRef.value!.Range(
          line,
          model.getLineMaxColumn(line),
          line,
          model.getLineMaxColumn(line)
        )
      : selection
  // Its own undo step, apart from whatever was typed before
  editor.pushUndoStop()
  editor.executeEdits('assistant', [{ range, text: placement.text, forceMoveMarkers: true }])
  editor.pushUndoStop()
  editor.focus()
  return true
}

// Replace from an answer: the whole code, as one undo step so ⌘Z brings the old code back
function replaceText(code: string): boolean {
  const editor = editorRef.value
  const model = editor?.getModel()
  if (!editor || !model) return false
  editor.pushUndoStop()
  editor.executeEdits('assistant', [
    { range: model.getFullModelRange(), text: code, forceMoveMarkers: true }
  ])
  editor.pushUndoStop()
  editor.setPosition({
    lineNumber: model.getLineCount(),
    column: model.getLineMaxColumn(model.getLineCount())
  })
  editor.focus()
  return true
}

// ── Snippets ──
let fieldDecorations: { clear(): void } | null = null
function paintFields(): void {
  const editor = editorRef.value
  const model = editor?.getModel()
  const monaco = monacoRef.value
  if (!editor || !model || !monaco) return
  fieldDecorations?.clear()
  fieldDecorations = editor.createDecorationsCollection(
    fieldRanges(model.getValue()).map((r) => {
      const a = model.getPositionAt(r.start)
      const b = model.getPositionAt(r.end)
      return {
        range: new monaco.Range(a.lineNumber, a.column, b.lineNumber, b.column),
        options: { inlineClassName: 'snippet-field' }
      }
    })
  )
}

// ⌥⌘F: the selection becomes the next numbered field, as one undo step
function makeField(): void {
  const editor = editorRef.value
  const model = editor?.getModel()
  const selection = editor?.getSelection()
  if (!editor || !model || !selection || selection.isEmpty()) return
  // Inside a default only } needs escaping; $ and \ stay as they are
  const text = model.getValueInRange(selection).replace(/\}/g, '\\}')
  const n = nextFieldNumber(model.getValue())
  editor.pushUndoStop()
  editor.executeEdits('snippet-field', [{ range: selection, text: `\${${n}:${text}}` }])
  editor.pushUndoStop()
}

// A snippet in at the cursor through Monaco's own snippet insert: Tab / ⇧Tab walk its fields.
// False when the editor is not ready, so the caller can fall back to plain text
function insertSnippet(text: string): boolean {
  const editor = editorRef.value
  const model = editor?.getModel()
  const selection = editor?.getSelection()
  const controller = editor?.getContribution?.('snippetController2')
  if (!editor || !model || !selection || !controller) return false
  // Placed like an answer's code: never glued onto a line or spliced into a statement
  const line = selection.positionLineNumber
  const placed = placeSnippet(
    {
      hasSelection: !selection.isEmpty(),
      column: selection.positionColumn,
      lineLength: model.getLineLength(line)
    },
    text
  )
  if (placed.where === 'lineEnd') {
    editor.setPosition({ lineNumber: line, column: model.getLineMaxColumn(line) })
  }
  editor.focus()
  editor.pushUndoStop()
  controller.insert(placed.text)
  editor.pushUndoStop()
  return true
}

/** What is selected, or '' (Save as snippet takes it) */
function selectedText(): string {
  const editor = editorRef.value
  const selection = editor?.getSelection()
  if (!editor || !selection || selection.isEmpty()) return ''
  return editor.getModel()?.getValueInRange(selection) ?? ''
}

defineExpose({
  focus,
  setRunMarkers,
  revealLine,
  insertText,
  replaceText,
  insertSnippet,
  selectedText
})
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

/* The editor sits on the content surface, like every panel body */
.code-editor :deep(.monaco-editor .margin) {
  background: var(--bg-primary) !important;
}

.code-editor :deep(.monaco-editor .monaco-editor-background) {
  background: var(--bg-primary) !important;
}
</style>

<style>
/* A snippet field, ${1:'failed'} in the file: highlighted where Monaco renders it (outside scoped CSS) */
.snippet-field {
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
  box-shadow: inset 0 -1px 0 var(--accent-color);
  border-radius: 2px;
}
</style>
