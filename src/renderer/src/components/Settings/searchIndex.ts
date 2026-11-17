import type { PreferencesPage } from '../../stores/settingsStore'

// One entry per row a page shows; `key` is the row's data-pref, so a result can light it up
export interface SettingsEntry {
  page: PreferencesPage
  key: string
  title: string
  description: string
  keywords: string
  /** Only while the page shows the row (it is behind a choice on that page) */
  when?: (ctx: SearchContext) => boolean
}

/** The choices that show or hide rows: the editor, the AI provider, the open project's mode */
export interface SearchContext {
  externalEditor?: string
  provider?: string
  mode?: string
}

export const SETTINGS_INDEX: SettingsEntry[] = [
  {
    page: 'general',
    key: 'theme',
    title: 'Theme',
    description: "The app's colours",
    keywords: 'dark light system appearance macos'
  },
  {
    page: 'general',
    key: 'externalEditor',
    title: 'Preferred editor',
    description: 'Opens files from the file browser',
    keywords: 'phpstorm vscode cursor zed sublime open in'
  },
  {
    page: 'general',
    key: 'externalEditorCustomCommand',
    title: 'Custom command',
    description: 'A command on your PATH, e.g. nvim',
    keywords: 'external editor',
    when: (c) => c.externalEditor === 'custom'
  },
  {
    page: 'general',
    key: 'featureFlags.databaseConnectionSwitcher',
    title: 'Database connection switcher',
    description: 'A dropdown in the drawer to switch between connections',
    keywords: 'experimental feature flag'
  },
  {
    page: 'editor',
    key: 'editorFontFamily',
    title: 'Font family',
    description: "The editor's font",
    keywords: 'typeface monospace'
  },
  {
    page: 'editor',
    key: 'editorFontSize',
    title: 'Font size',
    description: 'In pixels, 10–24',
    keywords: 'text zoom'
  },
  {
    page: 'editor',
    key: 'editorLineHeight',
    title: 'Line height',
    description: 'In pixels, 16–40',
    keywords: 'spacing'
  },
  {
    page: 'assistant',
    key: 'ai.enabled',
    title: 'Assistant',
    description: 'The panel beside the code, inline completions and the SQL help',
    keywords: 'ai on off enable'
  },
  {
    page: 'assistant',
    key: 'ai.provider',
    title: 'Provider',
    description: 'Claude Code, Anthropic, OpenAI, Google or Ollama',
    keywords: 'ai claude gpt gemini'
  },
  {
    page: 'assistant',
    key: 'ai.provider',
    title: 'API key',
    description: 'Kept encrypted on this Mac, never in the settings file',
    keywords: 'ai token secret anthropic openai google'
  },
  {
    page: 'assistant',
    key: 'ai.ollamaBaseUrl',
    title: 'Ollama URL',
    description: 'Your Ollama server',
    keywords: 'ai local model',
    when: (c) => c.provider === 'ollama'
  },
  {
    page: 'assistant',
    key: 'ai.claudeCode',
    title: 'Claude Code CLI',
    description: 'Your Claude subscription, through the CLI found in your login shell',
    keywords: 'ai log in login'
  },
  {
    page: 'assistant',
    key: 'ai.model',
    title: 'Model',
    description: 'Used for the panel; completions pick their own',
    keywords: 'ai sonnet opus haiku'
  },
  {
    page: 'assistant',
    key: 'ai.test',
    title: 'Test connection',
    description: 'Sends one short request with these settings',
    keywords: 'ai check'
  },
  {
    page: 'assistant',
    key: 'ai.autocomplete.enabled',
    title: 'Complete as I type',
    description: 'Ghost text in the editor; Tab accepts',
    keywords: 'ai inline completions autocomplete'
  },
  {
    page: 'assistant',
    key: 'ai.autocomplete.triggerDelay',
    title: 'Trigger delay',
    description: 'Pause before a completion is asked for',
    keywords: 'ai inline completions autocomplete debounce'
  },
  {
    page: 'assistant',
    key: 'ai.autocomplete.contextLines',
    title: 'Context lines',
    description: 'Lines around the cursor sent with each request',
    keywords: 'ai inline completions autocomplete'
  },
  {
    page: 'assistant',
    key: 'ai.autocomplete.model',
    title: 'Completion model',
    description: 'The model for inline completions',
    keywords: 'ai inline autocomplete'
  },
  {
    page: 'assistant',
    key: 'ai.autocomplete.maxTokens',
    title: 'Max tokens',
    description: 'Longest completion',
    keywords: 'ai inline completions autocomplete length'
  },
  {
    page: 'assistant',
    key: 'ai.basePrompt',
    title: 'Laravel context prompt',
    description: "Given to every conversation, after the project's CLAUDE.md",
    keywords: 'ai system prompt instructions'
  },
  {
    page: 'capture',
    key: 'rayAutoStart',
    title: 'Auto-start server',
    description: 'Start the debugger server when the app launches',
    keywords: 'ray laradumps debugger'
  },
  {
    page: 'capture',
    key: 'rayPort',
    title: 'Server port',
    description: 'Where ray() sends to. LaraDumps always uses 9191',
    keywords: 'debugger'
  },
  {
    page: 'capture',
    key: 'defaultTimeout',
    title: 'Execution timeout',
    description: 'Longest a Tinker run may take',
    keywords: 'run seconds'
  },
  {
    page: 'capture',
    key: 'debuggerGracePeriod',
    title: 'Event grace period',
    description: 'How long after a run late debugger events still count',
    keywords: 'ray dumps'
  },
  {
    page: 'capture',
    key: 'valueCapture.maxItems',
    title: 'Items per level',
    description: 'Array entries, collection items and object properties kept',
    keywords: 'captured values limit'
  },
  {
    page: 'capture',
    key: 'valueCapture.maxString',
    title: 'String length',
    description: 'Kilobytes kept per string',
    keywords: 'captured values limit'
  },
  {
    page: 'capture',
    key: 'valueCapture.maxDepth',
    title: 'Depth',
    description: 'Nesting kept before a value is folded',
    keywords: 'captured values limit'
  },
  {
    page: 'capture',
    key: 'hideEmptyCaptures',
    title: 'Hide the capture column until it has something',
    description:
      'Output takes the width until a query, request, log or dump arrives; clearing every panel hides it again',
    keywords: 'mosaic layout queries requests logs dumps panel width empty'
  },
  {
    page: 'environment',
    key: 'executionMode',
    title: 'Run Tinker with',
    description: 'Local, Sail, Docker Compose or Docker',
    keywords: 'execution mode environment container'
  },
  {
    page: 'environment',
    key: 'localPhpPath',
    title: 'PHP version',
    description: 'Found in Herd, Homebrew, MAMP and your PATH',
    keywords: 'local php binary',
    when: (c) => (c.mode ?? 'local') === 'local'
  },
  {
    page: 'environment',
    key: 'composePath',
    title: 'Compose file',
    description: 'For docker compose exec',
    keywords: 'docker compose service yml',
    when: (c) => c.mode === 'docker-compose'
  },
  {
    page: 'environment',
    key: 'containerName',
    title: 'Container',
    description: 'Its name or id',
    keywords: 'docker exec',
    when: (c) => c.mode === 'docker'
  },
  {
    page: 'environment',
    key: 'phpPath',
    title: 'PHP path',
    description: 'Inside the container',
    keywords: 'docker compose binary',
    when: (c) => c.mode === 'docker' || c.mode === 'docker-compose'
  },
  {
    page: 'environment',
    key: 'workDir',
    title: 'Working directory',
    description: 'Inside the container',
    keywords: 'docker compose path',
    when: (c) => c.mode === 'docker' || c.mode === 'docker-compose'
  },
  {
    page: 'environment',
    key: 'testDocker',
    title: 'Test connection',
    description: 'Runs PHP the way Tinker will',
    keywords: 'docker check'
  },
  {
    page: 'remotes',
    key: 'remotes',
    title: 'Remote servers',
    description: 'Run Tinker on production or staging over SSH',
    keywords: 'ssh host server user key forge deployer'
  },
  {
    page: 'database',
    key: 'dbHost',
    title: 'DB host',
    description: 'For example 127.0.0.1 or host.docker.internal',
    keywords: 'database override connection'
  },
  {
    page: 'database',
    key: 'dbPort',
    title: 'DB port',
    description: 'For a database in Docker on a non-standard port',
    keywords: 'database override connection'
  }
]

/** The entries where every word of the query appears in the title, description or keywords */
/** Rows matching every word; with a context, only rows the pages show right now */
export function searchSettings(query: string, ctx?: SearchContext): SettingsEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return SETTINGS_INDEX.filter((e) => {
    if (ctx && e.when && !e.when(ctx)) return false
    const text = `${e.title} ${e.description} ${e.keywords}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
}
