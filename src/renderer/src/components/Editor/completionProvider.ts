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

// Helper to generate a method snippet from MethodInfo
function generateMethodSnippet(method: MethodInfo): string {
  if (method.parameters.length === 0) {
    return `${method.name}()`
  }

  const params = method.parameters
    .filter(p => !p.hasDefault) // Only required params in snippet
    .map((p, i) => `\${${i + 1}:${p.name}}`)
    .join(', ')

  return `${method.name}(${params})`
}

// Helper to format method signature
function formatMethodSignature(method: MethodInfo): string {
  const params = method.parameters.map(p => {
    let sig = p.type ? `${p.type} ` : ''
    sig += `$${p.name}`
    if (p.hasDefault) sig += ' = ...'
    return sig
  }).join(', ')

  const returnType = method.returnType ? `: ${method.returnType}` : ''
  const staticPrefix = method.isStatic ? 'static ' : ''
  return `${staticPrefix}${method.name}(${params})${returnType}`
}

export function createPhpCompletionProvider(
  getClasses: () => Promise<ClassInfo[]>,
  getMethods: (className: string) => Promise<MethodInfo[]>,
  getFunctions: () => Promise<FunctionInfo[]>,
  getFacades: () => Promise<FacadeInfo[]>,
  getEloquentMethods: () => Promise<MethodInfo[]>,
  monaco: typeof Monaco
): Monaco.languages.CompletionItemProvider {
  // Cache for dynamic data
  let cachedClasses: ClassInfo[] = []
  let cachedFunctions: FunctionInfo[] = []
  let cachedFacades: FacadeInfo[] = []
  let cachedEloquentMethods: MethodInfo[] = []
  const methodCache = new Map<string, MethodInfo[]>()
  let dataLoaded = false

  // Pre-load dynamic data
  async function loadDynamicData() {
    if (dataLoaded) return
    try {
      const [classes, functions, facades, eloquentMethods] = await Promise.all([
        getClasses(),
        getFunctions(),
        getFacades(),
        getEloquentMethods()
      ])
      cachedClasses = classes
      cachedFunctions = functions
      cachedFacades = facades
      cachedEloquentMethods = eloquentMethods
      dataLoaded = true
      console.log('[CompletionProvider] Loaded', cachedClasses.length, 'classes,', cachedFunctions.length, 'functions,', cachedFacades.length, 'facades and', cachedEloquentMethods.length, 'Eloquent methods')
    } catch (e) {
      console.error('[CompletionProvider] Failed to load dynamic data:', e)
    }
  }

  // Check if a class is an Eloquent model
  function isEloquentModel(className: string): boolean {
    // Check if the class is in Models namespace or extends Model
    const classInfo = cachedClasses.find(c => c.name === className || c.shortName === className)
    if (!classInfo) return false

    // Classes in Models namespace are likely Eloquent models
    return classInfo.namespace.includes('Models') || classInfo.name.includes('\\Models\\')
  }

  // Check if a class is a Facade and get its accessor class
  function getFacadeAccessor(className: string): string | null {
    const facade = cachedFacades.find(f =>
      f.name === className ||
      f.fullName === className ||
      f.fullName.endsWith('\\' + className)
    )
    return facade?.accessorClass || null
  }

  // Resolve a short class name to full class name
  function resolveClassName(shortName: string): string | null {
    // First check if it's already a fully qualified name
    if (shortName.includes('\\')) {
      return shortName
    }

    // Look for matching class in cached classes (project classes first)
    const projectMatch = cachedClasses.find(c => c.shortName === shortName && !c.isVendor)
    if (projectMatch) return projectMatch.name

    // Look in facades
    const facadeMatch = cachedFacades.find(f => f.name === shortName)
    if (facadeMatch) return facadeMatch.fullName

    // Fall back to any class with matching short name
    const anyMatch = cachedClasses.find(c => c.shortName === shortName)
    if (anyMatch) return anyMatch.name

    return null
  }

  // Start loading immediately
  loadDynamicData()

  return {
    triggerCharacters: ['\\', ':', '>', '$', '.'],

    async provideCompletionItems(
      model: Monaco.editor.ITextModel,
      position: Monaco.Position
    ): Promise<Monaco.languages.CompletionList> {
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

      console.log('[CompletionProvider] word:', word.word, 'textBeforeCursor:', textBeforeCursor)

      const suggestions: Monaco.languages.CompletionItem[] = []

      // Check context
      const isAfterNew = /\bnew\s+[\w\\]*$/.test(textBeforeCursor)
      const isAfterArrow = /->[\w]*$/.test(textBeforeCursor)
      const isAfterDoubleColon = /::[\w]*$/.test(textBeforeCursor)
      const isInNamespace = /\\[\w\\]*$/.test(textBeforeCursor)

      // Trigger data load if not loaded yet
      if (!dataLoaded) {
        await loadDynamicData()
      }

      // If we're after :: or ->, show methods for the class
      if (isAfterDoubleColon || isAfterArrow) {
        // Extract the class name before :: or ->
        const classMatch = textBeforeCursor.match(/([\w\\]+)(?:::|->) *[\w]*$/)
        if (classMatch) {
          const shortClassName = classMatch[1]
          const fullClassName = resolveClassName(shortClassName)

          // Calculate the proper range for method suggestions
          // The range should only cover the method name part (after :: or ->)
          const methodRange: Monaco.IRange = {
            startLineNumber: position.lineNumber,
            endLineNumber: position.lineNumber,
            startColumn: word.startColumn,
            endColumn: position.column
          }

          console.log('[CompletionProvider] Looking up methods for:', shortClassName, '->', fullClassName)
          console.log('[CompletionProvider] methodRange:', methodRange, 'word:', word)

          if (fullClassName) {
            // Check cache first
            let methods = methodCache.get(fullClassName)
            if (!methods) {
              try {
                methods = await getMethods(fullClassName)
                methodCache.set(fullClassName, methods)
                console.log('[CompletionProvider] Loaded', methods.length, 'methods for', fullClassName)
              } catch (e) {
                console.error('[CompletionProvider] Failed to get methods for', fullClassName, e)
                methods = []
              }
            }

            // Track methods we've added to avoid duplicates
            const addedMethods = new Set<string>()

            // Add methods to suggestions
            for (const method of methods) {
              // For ::, only show static methods; for ->, show all public methods
              if (isAfterDoubleColon && !method.isStatic) continue

              addedMethods.add(method.name)
              suggestions.push({
                label: method.name,
                kind: method.isStatic
                  ? monaco.languages.CompletionItemKind.Function
                  : monaco.languages.CompletionItemKind.Method,
                insertText: generateMethodSnippet(method),
                insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                detail: method.isStatic ? 'static method' : 'method',
                documentation: formatMethodSignature(method),
                range: methodRange,
                sortText: '0' + method.name, // Methods first when in method context
                filterText: method.name
              })
            }

            // For Eloquent models, also add query builder methods (they're callable via __callStatic)
            if (isAfterDoubleColon && isEloquentModel(shortClassName)) {
              console.log('[CompletionProvider] Adding Eloquent methods for model:', shortClassName)

              for (const method of cachedEloquentMethods) {
                // Skip if we already have this method from reflection
                if (addedMethods.has(method.name)) continue

                suggestions.push({
                  label: method.name,
                  kind: monaco.languages.CompletionItemKind.Method,
                  insertText: generateMethodSnippet(method),
                  insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                  detail: 'Eloquent',
                  documentation: formatMethodSignature(method),
                  range: methodRange,
                  sortText: '1' + method.name, // After direct static methods
                  filterText: method.name
                })
              }
            }

            // For Facades, get methods from the underlying accessor class
            if (isAfterDoubleColon) {
              const accessorClass = getFacadeAccessor(shortClassName)
              if (accessorClass) {
                console.log('[CompletionProvider] Adding Facade accessor methods for:', shortClassName, '->', accessorClass)

                // Get methods from the accessor class
                let accessorMethods = methodCache.get(accessorClass)
                if (!accessorMethods) {
                  try {
                    accessorMethods = await getMethods(accessorClass)
                    methodCache.set(accessorClass, accessorMethods)
                    console.log('[CompletionProvider] Loaded', accessorMethods.length, 'accessor methods for', accessorClass)
                  } catch (e) {
                    console.error('[CompletionProvider] Failed to get accessor methods for', accessorClass, e)
                    accessorMethods = []
                  }
                }

                // Add public methods from accessor (facades forward all public methods)
                for (const method of accessorMethods) {
                  // Skip if we already have this method
                  if (addedMethods.has(method.name)) continue
                  // Skip magic methods
                  if (method.name.startsWith('__')) continue

                  addedMethods.add(method.name)
                  suggestions.push({
                    label: method.name,
                    kind: monaco.languages.CompletionItemKind.Method,
                    insertText: generateMethodSnippet(method),
                    insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                    detail: `via ${accessorClass.split('\\').pop()}`,
                    documentation: formatMethodSignature(method),
                    range: methodRange,
                    sortText: '1' + method.name, // After direct static methods
                    filterText: method.name
                  })
                }
              }
            }

            // Return early with just methods if we're in method context
            if (suggestions.length > 0) {
              console.log('[CompletionProvider] Returning', suggestions.length, 'method suggestions')
              console.log('[CompletionProvider] First few:', suggestions.slice(0, 3).map(s => ({ label: s.label, filterText: s.filterText, range: s.range, insertText: s.insertText })))
              console.log('[CompletionProvider] Looking for methods starting with:', word.word)
              // Mark as incomplete to force Monaco to show all results
              return { suggestions, incomplete: true }
            }
          }
        }
      }

      // Add project classes (App\Models\User, etc.)
      // Prioritize project classes over vendor classes
      for (const cls of cachedClasses) {
        const isProjectClass = !cls.isVendor
        const isModel = cls.namespace.includes('Models') || cls.name.includes('\\Models\\')

        // Determine type label based on class type
        let typeLabel = isProjectClass ? 'class' : 'vendor'
        if (isModel) typeLabel = 'Model'
        else if (cls.namespace.includes('Controllers')) typeLabel = 'Controller'
        else if (cls.namespace.includes('Jobs')) typeLabel = 'Job'
        else if (cls.namespace.includes('Events')) typeLabel = 'Event'
        else if (cls.namespace.includes('Listeners')) typeLabel = 'Listener'
        else if (cls.namespace.includes('Mail')) typeLabel = 'Mailable'
        else if (cls.namespace.includes('Notifications')) typeLabel = 'Notification'
        else if (cls.namespace.includes('Http\\Requests')) typeLabel = 'Request'
        else if (cls.namespace.includes('Facades')) typeLabel = 'Facade'

        // Sort priority: Models first, then project classes, then vendor
        let sortPrefix = '4' // vendor classes
        if (isModel && isProjectClass) sortPrefix = '0' // project models first
        else if (isProjectClass) sortPrefix = '1' // then other project classes
        else if (isModel) sortPrefix = '2' // then vendor models

        // Show namespace in the detail (right side), type in label description
        const namespaceDisplay = cls.namespace || '(global)'

        suggestions.push({
          label: {
            label: cls.shortName,
            description: namespaceDisplay,
            detail: ` ${typeLabel}`
          },
          kind: monaco.languages.CompletionItemKind.Class,
          insertText: cls.name, // Insert full namespace
          detail: cls.name, // Full class name shown in details panel
          documentation: `**${cls.name}**\n\nType: ${typeLabel}\nFile: ${cls.filePath}`,
          range,
          sortText: sortPrefix + cls.shortName,
          filterText: cls.shortName + ' ' + cls.name + ' ' + cls.namespace // Allow filtering by short name, full name, or namespace
        })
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
          sortText: isUserDefined ? '5' + func.name : '6' + func.name, // After classes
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
          sortText: '3' + facade.name, // After project classes, before vendor classes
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
          sortText: '9' + keyword, // Last
          filterText: keyword
        })
      }

      console.log('[CompletionProvider] Returning', suggestions.length, 'suggestions')
      return { suggestions }
    }
  }
}
