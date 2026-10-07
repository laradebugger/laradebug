import type * as Monaco from 'monaco-editor'
import type {
  ClassInfo,
  ClassMembers,
  MethodInfo,
  FunctionInfo,
  FacadeInfo,
  ModelPropertyInfo
} from '../../types'
import { lexicalContext, type KeyKind } from './completion/lexicalContext'
import { parseAccess } from './completion/exprParser'
import { resolveAccess, type Oracle } from './completion/typeResolver'
import { memberItems, type MemberItem } from './completion/memberItems'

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

/** What the provider asks main for (through useAutocomplete) */
export interface CompletionDeps {
  getClasses: () => Promise<ClassInfo[]>
  getFunctions: () => Promise<FunctionInfo[]>
  getFacades: () => Promise<FacadeInfo[]>
  getMembers: (className: string) => Promise<ClassMembers | null>
  getModelProperties: (modelClass: string) => Promise<ModelPropertyInfo[]>
  getStringKeys: (kind: KeyKind) => Promise<string[]>
  // The open project: the provider is registered once for the app, so its caches follow this
  projectKey: () => string | undefined
}

export function createPhpCompletionProvider(
  deps: CompletionDeps,
  monaco: typeof Monaco
): Monaco.languages.CompletionItemProvider {
  // Cache for dynamic data
  let cachedClasses: ClassInfo[] = []
  let cachedFunctions: FunctionInfo[] = []
  let cachedFacades: FacadeInfo[] = []
  // a class's members and a model's properties, per class, for as long as the class list is fresh
  const membersCache = new Map<string, Promise<ClassMembers | null>>()
  const propsCache = new Map<string, Promise<ModelPropertyInfo[]>>()
  const keysCache = new Map<KeyKind, { at: number; keys: Promise<string[]> }>()
  let dataLoaded = false
  let loadedAt = 0
  let loadedFor: string | undefined
  // A class created while the app is open shows up on the first request after this
  const FRESH_MS = 30_000
  // A project that does not load (no vendor/, a bad .env) is asked again after this, not on
  // every keystroke: each attempt boots Laravel in PHP
  const RETRY_MS = 10_000
  let attemptAt = 0

  // Another project: nothing cached for the last one applies
  function followProject(): void {
    const key = deps.projectKey()
    if (key === loadedFor) return
    loadedFor = key
    cachedClasses = []
    cachedFunctions = []
    cachedFacades = []
    membersCache.clear()
    propsCache.clear()
    keysCache.clear()
    dataLoaded = false
    attemptAt = 0
  }

  // One load at a time; a request while one runs waits for it
  let inflight: Promise<void> | null = null
  function loadDynamicData(): Promise<void> {
    followProject()
    if (dataLoaded && Date.now() - loadedAt < FRESH_MS) return Promise.resolve()
    if (!dataLoaded && !inflight && attemptAt && Date.now() - attemptAt < RETRY_MS)
      return Promise.resolve()
    if (!inflight) {
      attemptAt = Date.now()
      inflight = fetchDynamicData().finally(() => (inflight = null))
    }
    return inflight
  }

  async function fetchDynamicData() {
    const key = loadedFor
    try {
      const [classes, functions, facades] = await Promise.all([
        deps.getClasses(),
        deps.getFunctions(),
        deps.getFacades()
      ])
      // a load that raced a project switch is dropped
      if (key !== deps.projectKey()) return
      cachedClasses = classes
      cachedFunctions = functions
      cachedFacades = facades
      // nothing back (no project yet, PHP failed) is asked again on the next request
      dataLoaded = classes.length > 0
      loadedAt = Date.now()
      // members may have changed with the classes; the old ones stay until asked again
      membersCache.clear()
      propsCache.clear()
    } catch (e) {
      console.error('[CompletionProvider] Failed to load dynamic data:', e)
    }
  }

  const cached = <T>(
    map: Map<string, Promise<T>>,
    key: string,
    load: () => Promise<T>,
    empty: T
  ) => {
    let hit = map.get(key)
    if (!hit) {
      hit = load().catch(() => empty)
      map.set(key, hit)
    }
    return hit
  }

  // What the type resolver and the member lists ask about the project
  const oracle: Oracle = {
    members: (cls) => cached(membersCache, cls, () => deps.getMembers(cls), null),
    modelProperties: (cls) => cached(propsCache, cls, () => deps.getModelProperties(cls), []),
    resolveClass(name) {
      const clean = name.replace(/^\\/, '')
      if (clean.includes('\\')) return clean
      // Tinker aliases the project's classes and the facades by their short names
      const project = cachedClasses.find((c) => c.shortName === clean && !c.isVendor)
      if (project) return project.name
      const facade = cachedFacades.find((f) => f.name === clean)
      if (facade) return facade.fullName
      const vendor = cachedClasses.filter((c) => c.shortName === clean)
      return vendor.length === 1 ? vendor[0].name : null
    },
    facadeAccessor(fq) {
      const facade = cachedFacades.find((f) => f.fullName === fq)
      // Str, Arr, Collection, Carbon are listed with themselves as accessor: not facades
      if (!facade || facade.accessorClass === facade.fullName) return undefined
      return facade.accessorClass ?? null
    },
    functionReturn: (name) => cachedFunctions.find((f) => f.name === name)?.returnType ?? null,
    userModel: () =>
      cachedClasses.some((c) => c.name === 'App\\Models\\User') ? 'App\\Models\\User' : null
  }

  function keysFor(kind: KeyKind): Promise<string[]> {
    const hit = keysCache.get(kind)
    if (hit && Date.now() - hit.at < 60_000) return hit.keys
    const keys = deps.getStringKeys(kind).catch(() => [] as string[])
    keysCache.set(kind, { at: Date.now(), keys })
    return keys
  }

  const KIND: Record<MemberItem['kind'], keyof typeof monaco.languages.CompletionItemKind> = {
    method: 'Method',
    property: 'Property',
    relation: 'Reference',
    relationQuery: 'Method',
    case: 'EnumMember',
    constant: 'Constant',
    keyword: 'Keyword'
  }

  function toSuggestion(item: MemberItem, range: Monaco.IRange): Monaco.languages.CompletionItem {
    const base = {
      label: item.label,
      kind: monaco.languages.CompletionItemKind[
        KIND[item.kind]
      ] as Monaco.languages.CompletionItemKind,
      detail: item.detail,
      range,
      sortText: item.sort,
      filterText: item.label.replace(/\(\)$/, '')
    }
    if (item.method) {
      return {
        ...base,
        insertText: generateMethodSnippet(item.method),
        insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
        documentation: formatMethodSignature(item.method)
      }
    }
    return { ...base, insertText: item.label }
  }

  // Start loading immediately
  loadDynamicData()

  return {
    triggerCharacters: ['\\', ':', '>', '$', '.', "'", '"'],

    async provideCompletionItems(
      model: Monaco.editor.ITextModel,
      position: Monaco.Position
    ): Promise<Monaco.languages.CompletionList> {
      const word = model.getWordUntilPosition(position)
      const lineContent = model.getLineContent(position.lineNumber)
      const textBeforeCursor = lineContent.substring(0, position.column - 1)
      const before = model.getValueInRange({
        startLineNumber: 1,
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column
      })

      // A comment or a plain string gets nothing; a key argument gets its keys
      const lexical = lexicalContext(before)
      if (lexical.kind === 'comment') return { suggestions: [] }
      if (lexical.kind === 'string') {
        if (!lexical.key || lexical.prefix.includes('\n')) return { suggestions: [] }
        const keys = await keysFor(lexical.key)
        const range: Monaco.IRange = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: position.column - lexical.prefix.length,
          endColumn: position.column
        }
        return {
          suggestions: keys.map((key) => ({
            label: key,
            kind: monaco.languages.CompletionItemKind.Value,
            insertText: key,
            filterText: key,
            sortText: key,
            detail: lexical.key!,
            range
          }))
        }
      }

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

      const suggestions: Monaco.languages.CompletionItem[] = []

      // This project's data: loaded first; once there, a stale list answers now and refreshes
      // in the background; a project switch loads afresh
      followProject()
      if (dataLoaded) void loadDynamicData()
      else await loadDynamicData()

      // After ->, ?-> or ::, what the expression before it is; unknown offers nothing (never
      // every class). incomplete: what is offered depends on how much is typed.
      // inside a string, interpolation ("{$user->") is code from where it starts
      const from = lexical.from ?? 0
      const access = parseAccess(before.slice(from))
      if (access) {
        const resolved = await resolveAccess(before, oracle, from)
        if (!resolved?.type) return { suggestions: [], incomplete: true }
        const methodRange: Monaco.IRange = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: position.column - access.partial.length,
          endColumn: position.column
        }
        const items = await memberItems(resolved.type, access.partial, oracle)
        return { suggestions: items.map((i) => toSuggestion(i, methodRange)), incomplete: true }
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
