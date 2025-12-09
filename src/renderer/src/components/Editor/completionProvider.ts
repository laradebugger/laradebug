import type * as Monaco from 'monaco-editor'
import type { ClassInfo, MethodInfo, FunctionInfo, FacadeInfo } from '../../types'

// PHP keywords
const phpKeywords = [
  'class', 'function', 'public', 'private', 'protected', 'static',
  'return', 'if', 'else', 'elseif', 'foreach', 'for', 'while', 'do',
  'switch', 'case', 'break', 'continue', 'default',
  'try', 'catch', 'throw', 'finally', 'new', 'use', 'namespace',
  'extends', 'implements', 'interface', 'trait', 'abstract', 'final',
  'const', 'echo', 'print', 'array', 'true', 'false', 'null',
  'instanceof', 'clone', 'yield', 'match', 'fn', 'readonly'
]

// Helper to generate a function snippet from FunctionInfo
function generateFunctionSnippet(func: FunctionInfo): string {
  if (func.parameters.length === 0) {
    return `${func.name}()`
  }

  const params = func.parameters
    .filter(p => !p.hasDefault) // Only required params in snippet
    .map((p, i) => `\${${i + 1}:${p.name}}`)
    .join(', ')

  return `${func.name}(${params})`
}

// Helper to format function signature
function formatFunctionSignature(func: FunctionInfo): string {
  const params = func.parameters.map(p => {
    let sig = p.type ? `${p.type} ` : ''
    sig += `$${p.name}`
    if (p.hasDefault) sig += ' = ...'
    return sig
  }).join(', ')

  const returnType = func.returnType ? `: ${func.returnType}` : ''
  return `${func.name}(${params})${returnType}`
}

export function createPhpCompletionProvider(
  getClasses: () => Promise<ClassInfo[]>,
  getMethods: (className: string) => Promise<MethodInfo[]>,
  getFunctions: () => Promise<FunctionInfo[]>,
  getFacades: () => Promise<FacadeInfo[]>,
  monaco: typeof Monaco
): Monaco.languages.CompletionItemProvider {
  // Cache for dynamic data
  let cachedFunctions: FunctionInfo[] = []
  let cachedFacades: FacadeInfo[] = []
  let dataLoaded = false

  // Pre-load dynamic data
  async function loadDynamicData() {
    if (dataLoaded) return
    try {
      const [functions, facades] = await Promise.all([
        getFunctions(),
        getFacades()
      ])
      cachedFunctions = functions
      cachedFacades = facades
      dataLoaded = true
      console.log('[CompletionProvider] Loaded', cachedFunctions.length, 'functions and', cachedFacades.length, 'facades')
    } catch (e) {
      console.error('[CompletionProvider] Failed to load dynamic data:', e)
    }
  }

  // Start loading immediately
  loadDynamicData()

  return {
    triggerCharacters: ['\\', ':', '>', '$', '.'],

    provideCompletionItems(
      model: Monaco.editor.ITextModel,
      position: Monaco.Position
    ): Monaco.languages.CompletionList {
      console.log('[CompletionProvider] provideCompletionItems called')

      const word = model.getWordUntilPosition(position)
      const range: Monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn
      }

      const lineContent = model.getLineContent(position.lineNumber)
      const textBeforeCursor = lineContent.substring(0, position.column - 1)

      console.log('[CompletionProvider] word:', word.word, 'lineContent:', lineContent)

      const suggestions: Monaco.languages.CompletionItem[] = []

      // Check context
      const isAfterNew = /\bnew\s+[\w\\]*$/.test(textBeforeCursor)
      const isAfterArrow = /->[\w]*$/.test(textBeforeCursor)
      const isAfterDoubleColon = /::[\w]*$/.test(textBeforeCursor)
      const isInNamespace = /\\[\w\\]*$/.test(textBeforeCursor)

      // Suggest class names after "new" or in namespace context
      if (isAfterNew || isInNamespace) {
        // Async class loading - for now just show a loading indicator
        getClasses().then(classes => {
          // Classes will be cached for next time
        }).catch(() => {})
      }

      // Suggest methods after -> or ::
      if (isAfterArrow || isAfterDoubleColon) {
        const classMatch = textBeforeCursor.match(/([\w\\]+)::$/)
        if (classMatch) {
          getMethods(classMatch[1]).then(() => {}).catch(() => {})
        }
      }

      // Trigger data load if not loaded yet
      if (!dataLoaded) {
        loadDynamicData()
      }

      // Add dynamically loaded functions (Laravel helpers + user helpers)
      for (const func of cachedFunctions) {
        const isUserDefined = func.isUserDefined
        suggestions.push({
          label: func.name,
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: generateFunctionSnippet(func),
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail: isUserDefined ? 'User helper' : 'Laravel helper',
          documentation: formatFunctionSignature(func),
          range,
          sortText: isUserDefined ? '0' + func.name : '1' + func.name, // User functions first
          filterText: func.name
        })
      }

      // Add dynamically loaded facades
      for (const facade of cachedFacades) {
        suggestions.push({
          label: facade.name,
          kind: monaco.languages.CompletionItemKind.Class,
          insertText: facade.name,
          detail: 'Facade',
          documentation: facade.accessorClass
            ? `Facade for: ${facade.accessorClass}\n\nFull name: ${facade.fullName}`
            : `Full name: ${facade.fullName}`,
          range,
          sortText: '2' + facade.name,
          filterText: facade.name
        })
      }

      // Always add PHP keywords - let Monaco filter them
      for (const keyword of phpKeywords) {
        suggestions.push({
          label: keyword,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText: keyword,
          range,
          sortText: '3' + keyword,
          filterText: keyword
        })
      }

      console.log('[CompletionProvider] Returning', suggestions.length, 'suggestions')
      return { suggestions }
    }
  }
}
