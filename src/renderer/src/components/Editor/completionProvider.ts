import type * as Monaco from 'monaco-editor'
import { eloquentTier, eloquentInstanceTier, isFrameworkMethod } from './eloquentMembers'
import type {
  ClassInfo,
  MethodInfo,
  FunctionInfo,
  FacadeInfo,
  ModelPropertyInfo
} from '../../types'

// prettier-ignore
const phpKeywords = [
  'class', 'function', 'public', 'private', 'protected', 'static', 'return',
  'if', 'else', 'elseif', 'foreach', 'for', 'while', 'do',
  'switch', 'case', 'break', 'continue', 'default',
  'try', 'catch', 'throw', 'finally',
  'new', 'use', 'namespace', 'extends', 'implements', 'interface', 'trait',
  'abstract', 'final', 'const', 'echo', 'print', 'array',
  'true', 'false', 'null', 'instanceof', 'clone', 'yield', 'match', 'fn', 'readonly'
]

// Helper to generate a function snippet from FunctionInfo
function generateFunctionSnippet(func: FunctionInfo): string {
  if (func.parameters.length === 0) {
    return `${func.name}()`
  }

  const params = func.parameters
    .filter((p) => !p.hasDefault) // Only required params in snippet
    .map((p, i) => `\${${i + 1}:${p.name}}`)
    .join(', ')

  return `${func.name}(${params})`
}

// Helper to format function signature
function formatFunctionSignature(func: FunctionInfo): string {
  const params = func.parameters
    .map((p) => {
      let sig = p.type ? `${p.type} ` : ''
      sig += `$${p.name}`
      if (p.hasDefault) sig += ' = ...'
      return sig
    })
    .join(', ')

  const returnType = func.returnType ? `: ${func.returnType}` : ''
  return `${func.name}(${params})${returnType}`
}

// Helper to generate a method snippet from MethodInfo
function generateMethodSnippet(method: MethodInfo): string {
  if (method.parameters.length === 0) {
    return `${method.name}()`
  }

  const params = method.parameters
    .filter((p) => !p.hasDefault) // Only required params in snippet
    .map((p, i) => `\${${i + 1}:${p.name}}`)
    .join(', ')

  return `${method.name}(${params})`
}

// Helper to format method signature
function formatMethodSignature(method: MethodInfo): string {
  const params = method.parameters
    .map((p) => {
      let sig = p.type ? `${p.type} ` : ''
      sig += `$${p.name}`
      if (p.hasDefault) sig += ' = ...'
      return sig
    })
    .join(', ')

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
  getModelProperties: (modelClass: string) => Promise<ModelPropertyInfo[]>,
  monaco: typeof Monaco,
  // The open project: the provider is registered once for the app, so its caches follow this
  projectKey: () => string | undefined = () => undefined
): Monaco.languages.CompletionItemProvider {
  // Cache for dynamic data
  let cachedClasses: ClassInfo[] = []
  let cachedFunctions: FunctionInfo[] = []
  let cachedFacades: FacadeInfo[] = []
  let cachedEloquentMethods: MethodInfo[] = []
  const methodCache = new Map<string, MethodInfo[]>()
  const modelPropertiesCache = new Map<string, ModelPropertyInfo[]>()
  let dataLoaded = false
  let loadedAt = 0
  let loadedFor: string | undefined
  // A class created while the app is open shows up on the first request after this
  const FRESH_MS = 30_000

  // Another project: nothing cached for the last one applies
  function followProject(): void {
    const key = projectKey()
    if (key === loadedFor) return
    loadedFor = key
    cachedClasses = []
    cachedFunctions = []
    cachedFacades = []
    cachedEloquentMethods = []
    methodCache.clear()
    modelPropertiesCache.clear()
    dataLoaded = false
  }

  // Infer variable types from the code
  // Patterns to detect:
  // - $user = User::first() / find() / findOrFail() / create() etc.
  // - $user = new User()
  // - $users = User::all() / get() / paginate() - these return collections, not single models
  function inferVariableType(fullCode: string, variableName: string): string | null {
    // Remove the $ from variable name for matching
    const varName = variableName.replace(/^\$/, '')

    // Pattern: $var = ClassName::method() where method returns single model
    const singleModelMethods = [
      'first',
      'firstOrFail',
      'find',
      'findOrFail',
      'findOrNew',
      'firstOrNew',
      'firstOrCreate',
      'updateOrCreate',
      'sole',
      'create'
    ]
    const singleModelPattern = new RegExp(
      `\\$${varName}\\s*=\\s*([A-Z][a-zA-Z0-9_\\\\]*)::(?:${singleModelMethods.join('|')})\\s*\\(`,
      'g'
    )

    let match = singleModelPattern.exec(fullCode)
    if (match) {
      return match[1]
    }

    // Pattern: $var = new ClassName()
    const newPattern = new RegExp(
      `\\$${varName}\\s*=\\s*new\\s+([A-Z][a-zA-Z0-9_\\\\]*)\\s*\\(`,
      'g'
    )
    match = newPattern.exec(fullCode)
    if (match) {
      return match[1]
    }

    // Pattern: $var = ClassName::query()->first() or similar chained calls ending in single model method
    const chainedPattern = new RegExp(
      `\\$${varName}\\s*=\\s*([A-Z][a-zA-Z0-9_\\\\]*)::.*->(?:${singleModelMethods.join('|')})\\s*\\(`,
      'g'
    )
    match = chainedPattern.exec(fullCode)
    if (match) {
      return match[1]
    }

    return null
  }

  // Pre-load dynamic data
  // One load at a time; a request while one runs waits for it
  let inflight: Promise<void> | null = null
  function loadDynamicData(): Promise<void> {
    followProject()
    if (dataLoaded && Date.now() - loadedAt < FRESH_MS) return Promise.resolve()
    if (!inflight) inflight = fetchDynamicData().finally(() => (inflight = null))
    return inflight
  }

  async function fetchDynamicData() {
    const key = loadedFor
    try {
      const [classes, functions, facades, eloquentMethods] = await Promise.all([
        getClasses(),
        getFunctions(),
        getFacades(),
        getEloquentMethods()
      ])
      // a load that raced a project switch is dropped
      if (key !== projectKey()) return
      cachedClasses = classes
      cachedFunctions = functions
      cachedFacades = facades
      cachedEloquentMethods = eloquentMethods
      // nothing back (no project yet, PHP failed) is asked again on the next request
      dataLoaded = classes.length > 0
      loadedAt = Date.now()
      // methods may have changed with the classes; the old list stays until the new one is in
      methodCache.clear()
      modelPropertiesCache.clear()
      console.log(
        '[CompletionProvider] Loaded',
        cachedClasses.length,
        'classes,',
        cachedFunctions.length,
        'functions,',
        cachedFacades.length,
        'facades and',
        cachedEloquentMethods.length,
        'Eloquent methods'
      )
    } catch (e) {
      console.error('[CompletionProvider] Failed to load dynamic data:', e)
    }
  }

  // Check if a class is an Eloquent model
  function isEloquentModel(className: string): boolean {
    // Check if the class is in Models namespace or extends Model
    const classInfo = cachedClasses.find((c) => c.name === className || c.shortName === className)
    if (!classInfo) return false

    // Classes in Models namespace are likely Eloquent models
    return classInfo.namespace.includes('Models') || classInfo.name.includes('\\Models\\')
  }

  // Check if a class is an Action class (reserved for future use)
  function _isActionClass(className: string): boolean {
    const classInfo = cachedClasses.find((c) => c.name === className || c.shortName === className)
    if (!classInfo) return false

    // Classes in Actions namespace are Action classes
    return classInfo.namespace.includes('Actions') || classInfo.name.includes('\\Actions\\')
  }
  void _isActionClass // Suppress unused warning

  // Check if a class is a Facade and get its accessor class
  function getFacadeAccessor(className: string): string | null {
    const facade = cachedFacades.find(
      (f) =>
        f.name === className || f.fullName === className || f.fullName.endsWith('\\' + className)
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
    const projectMatch = cachedClasses.find((c) => c.shortName === shortName && !c.isVendor)
    if (projectMatch) return projectMatch.name

    // Look in facades
    const facadeMatch = cachedFacades.find((f) => f.name === shortName)
    if (facadeMatch) return facadeMatch.fullName

    // Fall back to any class with matching short name
    const anyMatch = cachedClasses.find((c) => c.shortName === shortName)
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
      const lineContent = model.getLineContent(position.lineNumber)
      const textBeforeCursor = lineContent.substring(0, position.column - 1)

      // Check if we're typing a namespace path (e.g., App\Actions\Te)
      // If so, we need to expand the range to include the full namespace path
      const namespaceMatch = textBeforeCursor.match(/([\w\\]+)$/)
      const namespacePrefix = namespaceMatch ? namespaceMatch[1] : ''
      const hasNamespace = namespacePrefix.includes('\\')

      // Calculate range - if we have a namespace path, include the whole path
      let range: Monaco.IRange
      if (hasNamespace && namespaceMatch) {
        range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: position.column - namespacePrefix.length,
          endColumn: position.column
        }
      } else {
        range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn
        }
      }

      console.log(
        '[CompletionProvider] word:',
        word.word,
        'namespacePrefix:',
        namespacePrefix,
        'textBeforeCursor:',
        textBeforeCursor
      )

      const suggestions: Monaco.languages.CompletionItem[] = []

      // Check context
      const _isAfterNew = /\bnew\s+[\w\\]*$/.test(textBeforeCursor)
      const isAfterArrow = /->[\w]*$/.test(textBeforeCursor)
      const isAfterDoubleColon = /::[\w]*$/.test(textBeforeCursor)
      const _isInNamespace = /\\[\w\\]*$/.test(textBeforeCursor)
      ;(void _isAfterNew, _isInNamespace) // Reserved for future use

      // This project's data: loaded first; once there, a stale list answers now and refreshes
      // in the background; a project switch loads afresh
      followProject()
      if (dataLoaded) void loadDynamicData()
      else await loadDynamicData()

      // If we're after :: or ->, show methods for the class
      if (isAfterDoubleColon || isAfterArrow) {
        // Check if this is a variable access (e.g., $user->)
        const variableMatch = textBeforeCursor.match(/(\$\w+)-> *[\w]*$/)

        if (isAfterArrow && variableMatch) {
          // Variable access - try to infer the type
          const variableName = variableMatch[1]
          const fullCode = model.getValue()
          const inferredType = inferVariableType(fullCode, variableName)

          console.log(
            '[CompletionProvider] Variable access:',
            variableName,
            'inferred type:',
            inferredType
          )

          if (inferredType) {
            const fullClassName = resolveClassName(inferredType)

            if (fullClassName) {
              // Calculate the proper range for property/method suggestions
              const methodRange: Monaco.IRange = {
                startLineNumber: position.lineNumber,
                endLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endColumn: position.column
              }

              // Handle Eloquent models specially (show properties + methods)
              if (isEloquentModel(inferredType)) {
                console.log('[CompletionProvider] Variable is Eloquent model:', fullClassName)

                // Get model properties (attributes, relationships, accessors)
                let properties = modelPropertiesCache.get(fullClassName)
                if (!properties) {
                  try {
                    properties = await getModelProperties(fullClassName)
                    modelPropertiesCache.set(fullClassName, properties)
                    console.log(
                      '[CompletionProvider] Loaded',
                      properties.length,
                      'properties for',
                      fullClassName
                    )
                  } catch (e) {
                    console.error(
                      '[CompletionProvider] Failed to get properties for',
                      fullClassName,
                      e
                    )
                    properties = []
                  }
                }

                const addedItems = new Set<string>()

                // Add model properties (attributes first, then relationships)
                for (const prop of properties) {
                  addedItems.add(prop.name)

                  let detail = ''
                  let documentation = ''
                  let insertText = prop.name

                  if (prop.type === 'attribute') {
                    detail = prop.dataType || 'attribute'
                    documentation = `Model attribute: ${prop.name}`
                    if (prop.dataType) {
                      documentation += `\n\nType: ${prop.dataType}`
                    }
                  } else if (prop.type === 'relationship') {
                    detail = prop.relationshipType || 'relationship'
                    documentation = `Relationship: ${prop.relationshipType || 'relation'}`
                    if (prop.relatedModel) {
                      documentation += `\n\nRelated model: ${prop.relatedModel}`
                    }
                    // For relationships, also offer the method call version
                  } else if (prop.type === 'accessor') {
                    detail = 'accessor'
                    documentation = `Accessor attribute: ${prop.name}`
                  }

                  // Add property access
                  suggestions.push({
                    label: prop.name,
                    kind:
                      prop.type === 'relationship'
                        ? monaco.languages.CompletionItemKind.Reference
                        : monaco.languages.CompletionItemKind.Property,
                    insertText: insertText,
                    detail: detail,
                    documentation: documentation,
                    range: methodRange,
                    sortText: prop.type === 'attribute' ? '0' + prop.name : '1' + prop.name,
                    filterText: prop.name
                  })

                  // For relationships, also add method call version (e.g., ->teams())
                  if (prop.type === 'relationship') {
                    suggestions.push({
                      label: prop.name + '()',
                      kind: monaco.languages.CompletionItemKind.Method,
                      insertText: prop.name + '()',
                      detail: `${prop.relationshipType || 'relationship'} query`,
                      documentation: `Query the ${prop.name} relationship\n\nReturns: Query builder for ${prop.relatedModel || 'related model'}`,
                      range: methodRange,
                      sortText: '2' + prop.name,
                      filterText: prop.name
                    })
                  }
                }

                // Also add instance methods from the model class
                let methods = methodCache.get(fullClassName)
                if (!methods) {
                  try {
                    methods = await getMethods(fullClassName)
                    methodCache.set(fullClassName, methods)
                  } catch (e) {
                    methods = []
                  }
                }

                // Your own methods after the properties, then the everyday calls; the rest of
                // Model once two letters are typed; its plumbing never
                const typed = word.word.length
                for (const method of methods) {
                  if (method.isStatic) continue // Skip static methods for instance access
                  if (addedItems.has(method.name)) continue
                  // getTitleAttribute / setTitleAttribute: the title property, listed above
                  if (/^(get|set)[A-Z]\w*Attribute$/.test(method.name)) continue
                  const framework = isFrameworkMethod(method.declaringClass)
                  const tier = framework ? eloquentInstanceTier(method.name) : 'common'
                  if (tier === 'hidden' || (tier === 'more' && typed < 2)) continue

                  addedItems.add(method.name)
                  suggestions.push({
                    label: method.name,
                    kind: monaco.languages.CompletionItemKind.Method,
                    insertText: generateMethodSnippet(method),
                    insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                    detail: 'method',
                    documentation: formatMethodSignature(method),
                    range: methodRange,
                    sortText: (!framework ? '3' : tier === 'common' ? '4' : '5') + method.name,
                    filterText: method.name
                  })
                }

                if (suggestions.length > 0) {
                  return { suggestions, incomplete: true }
                }
              } else {
                // Handle non-model classes (Actions, Services, etc.)
                // Get type label for better documentation
                const classInfo = cachedClasses.find(
                  (c) => c.name === fullClassName || c.shortName === inferredType
                )
                let typeLabel = 'class'
                if (classInfo) {
                  if (classInfo.namespace.includes('Actions')) typeLabel = 'Action'
                  else if (classInfo.namespace.includes('Services')) typeLabel = 'Service'
                  else if (classInfo.namespace.includes('Jobs')) typeLabel = 'Job'
                }

                console.log('[CompletionProvider] Variable is', typeLabel + ':', fullClassName)

                // Get instance methods
                let methods = methodCache.get(fullClassName)
                if (!methods) {
                  try {
                    methods = await getMethods(fullClassName)
                    methodCache.set(fullClassName, methods)
                    console.log(
                      '[CompletionProvider] Loaded',
                      methods.length,
                      'methods for',
                      fullClassName
                    )
                  } catch (e) {
                    console.error(
                      '[CompletionProvider] Failed to get methods for',
                      fullClassName,
                      e
                    )
                    methods = []
                  }
                }

                for (const method of methods) {
                  if (method.isStatic) continue // Skip static methods for instance access

                  suggestions.push({
                    label: method.name,
                    kind: monaco.languages.CompletionItemKind.Method,
                    insertText: generateMethodSnippet(method),
                    insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                    detail: typeLabel + ' method',
                    documentation: formatMethodSignature(method),
                    range: methodRange,
                    sortText: '0' + method.name,
                    filterText: method.name
                  })
                }

                if (suggestions.length > 0) {
                  return { suggestions, incomplete: true }
                }
              }
            }
          }
        }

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

          console.log(
            '[CompletionProvider] Looking up methods for:',
            shortClassName,
            '->',
            fullClassName
          )
          console.log('[CompletionProvider] methodRange:', methodRange, 'word:', word)

          if (fullClassName) {
            // Check cache first
            let methods = methodCache.get(fullClassName)
            if (!methods) {
              try {
                methods = await getMethods(fullClassName)
                methodCache.set(fullClassName, methods)
                console.log(
                  '[CompletionProvider] Loaded',
                  methods.length,
                  'methods for',
                  fullClassName
                )
              } catch (e) {
                console.error('[CompletionProvider] Failed to get methods for', fullClassName, e)
                methods = []
              }
            }

            // Track methods we've added to avoid duplicates
            const addedMethods = new Set<string>()

            // A model after `::`: its own methods and scopes, then the everyday Eloquent calls;
            // the rest of the builder once two letters are typed; framework plumbing never
            const modelStatic = isAfterDoubleColon && isEloquentModel(shortClassName)
            const typed = word.word.length
            const offered = (name: string) => {
              const tier = eloquentTier(name)
              return tier === 'common' || (tier === 'more' && typed >= 2)
            }

            // Add methods to suggestions
            for (const method of methods) {
              // For ::, only show static methods; for ->, show all public methods
              if (isAfterDoubleColon && !method.isStatic) continue
              const framework = isFrameworkMethod(method.declaringClass)
              if (modelStatic && framework && !offered(method.name)) continue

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
                // the model's own first, then the framework's
                sortText: (modelStatic && framework ? '1' : '0') + method.name,
                filterText: method.name
              })
            }

            // For Eloquent models, also add query builder methods (they're callable via __callStatic)
            if (modelStatic) {
              for (const method of cachedEloquentMethods) {
                // Skip if we already have this method from reflection
                if (addedMethods.has(method.name) || !offered(method.name)) continue
                addedMethods.add(method.name)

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
                // Get methods from the accessor class
                let accessorMethods = methodCache.get(accessorClass)
                if (!accessorMethods) {
                  try {
                    accessorMethods = await getMethods(accessorClass)
                    methodCache.set(accessorClass, accessorMethods)
                    console.log(
                      '[CompletionProvider] Loaded',
                      accessorMethods.length,
                      'accessor methods for',
                      accessorClass
                    )
                  } catch (e) {
                    console.error(
                      '[CompletionProvider] Failed to get accessor methods for',
                      accessorClass,
                      e
                    )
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
              // Mark as incomplete to force Monaco to show all results
              return { suggestions, incomplete: true }
            }
          }
        }
      }

      // Add project classes (App\Models\User, etc.)
      // Prioritize project classes over vendor classes
      for (const cls of cachedClasses) {
        // If we have a namespace prefix, only show classes that match
        if (hasNamespace) {
          const lowerPrefix = namespacePrefix.toLowerCase()
          const lowerFullName = cls.name.toLowerCase()
          // Check if the full class name starts with the typed prefix
          if (!lowerFullName.startsWith(lowerPrefix)) {
            continue
          }
        }

        const isProjectClass = !cls.isVendor
        const isModel = cls.namespace.includes('Models') || cls.name.includes('\\Models\\')

        // Determine type label based on class type
        let typeLabel = isProjectClass ? 'class' : 'vendor'
        if (isModel) typeLabel = 'Model'
        else if (cls.namespace.includes('Actions')) typeLabel = 'Action'
        else if (cls.namespace.includes('Controllers')) typeLabel = 'Controller'
        else if (cls.namespace.includes('Jobs')) typeLabel = 'Job'
        else if (cls.namespace.includes('Events')) typeLabel = 'Event'
        else if (cls.namespace.includes('Listeners')) typeLabel = 'Listener'
        else if (cls.namespace.includes('Mail')) typeLabel = 'Mailable'
        else if (cls.namespace.includes('Notifications')) typeLabel = 'Notification'
        else if (cls.namespace.includes('Http\\Requests')) typeLabel = 'Request'
        else if (cls.namespace.includes('Facades')) typeLabel = 'Facade'
        else if (cls.namespace.includes('Services')) typeLabel = 'Service'

        // Check if it's an Action class
        const isAction = cls.namespace.includes('Actions') || cls.name.includes('\\Actions\\')

        // Sort priority: Models first, then Actions, then other project classes, then vendor
        let sortPrefix = '5' // vendor classes
        if (isModel && isProjectClass)
          sortPrefix = '0' // project models first
        else if (isAction && isProjectClass)
          sortPrefix = '1' // project actions second
        else if (isProjectClass)
          sortPrefix = '2' // then other project classes
        else if (isModel)
          sortPrefix = '3' // then vendor models
        else if (isAction) sortPrefix = '4' // then vendor actions

        // Show namespace in the detail (right side), type in label description
        const namespaceDisplay = cls.namespace || '(global)'

        // When typing a namespace path, we've already filtered classes server-side
        // The problem is Monaco tries to match its "word" (text after \) against filterText
        // Monaco's filtering: it checks if filterText starts with the "word"
        //
        // Example: User types "App\Ac"
        // - namespacePrefix = "App\Ac"
        // - word.word = "Ac" (Monaco's word boundary is at backslash)
        // - cls.name = "App\Actions\TestAction"
        //
        // Monaco uses fuzzy matching on filterText, but we can bypass filtering entirely
        // by setting filterText to exactly match what the user is typing (the word).
        // Since we already did our own filtering above, we just need Monaco to show all results.
        // The short name first: Monaco scores a match at the start, so `Mone` finds Money before
        // Monolog\…; the full name after it still matches a namespace typed without a backslash
        let effectiveFilterText: string = `${cls.shortName} ${cls.name}`
        if (hasNamespace) {
          // Set filterText to start with the word the user is typing
          // This ensures Monaco's filter passes for all our pre-filtered results
          // Use word.word as the filterText prefix to guarantee it passes Monaco's filter
          effectiveFilterText = word.word + '_' + cls.name
        }

        const suggestion: Monaco.languages.CompletionItem = {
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
          sortText: sortPrefix + cls.shortName
        }
        // Only set filterText if we have a specific value
        if (effectiveFilterText) {
          suggestion.filterText = effectiveFilterText
        }
        suggestions.push(suggestion)
      }

      // Only add functions, facades, and keywords when NOT typing a namespace path
      // When typing "App\Ac", we only want namespace-matching classes
      if (!hasNamespace) {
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

        // Add PHP keywords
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
      }

      // Debug: Log some class suggestions with their filterText
      if (hasNamespace) {
        const classSuggestions = suggestions
          .filter((s) => s.kind === monaco.languages.CompletionItemKind.Class)
          .slice(0, 10)
        console.log(
          '[CompletionProvider] Sample class suggestions:',
          JSON.stringify(
            classSuggestions.map((s) => ({
              label: typeof s.label === 'object' ? s.label.label : s.label,
              filterText: s.filterText,
              insertText: s.insertText,
              range: s.range
            })),
            null,
            2
          )
        )
        // Also log range info
        console.log('[CompletionProvider] Range info:', {
          namespacePrefix,
          word: word.word,
          startColumn: word.startColumn,
          rangeStart: range.startColumn,
          rangeEnd: range.endColumn
        })
      }
      console.log(
        '[CompletionProvider] Returning',
        suggestions.length,
        'suggestions, hasNamespace:',
        hasNamespace,
        'word:',
        word.word
      )
      // Return incomplete: true when typing namespace paths to force Monaco to re-query
      return { suggestions, incomplete: hasNamespace }
    }
  }
}
