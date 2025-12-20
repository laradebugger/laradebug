import type * as Monaco from 'monaco-editor'
import type { AIAutocompleteSettings, AIProvider } from '@shared/types'

let debounceTimer: ReturnType<typeof setTimeout> | null = null

export interface AICompletionProviderOptions {
  getSettings: () => AIAutocompleteSettings | undefined
  getProvider: () => AIProvider | undefined
}

/**
 * Creates an AI-powered inline completion provider for Monaco editor.
 * Provides ghost text suggestions based on AI code completion.
 */
export function createAIInlineCompletionProvider(
  monaco: typeof Monaco,
  options: AICompletionProviderOptions
): Monaco.languages.InlineCompletionsProvider {
  return {
    provideInlineCompletions: async (
      model: Monaco.editor.ITextModel,
      position: Monaco.Position,
      _context: Monaco.languages.InlineCompletionContext,
      token: Monaco.CancellationToken
    ): Promise<Monaco.languages.InlineCompletions> => {
      const settings = options.getSettings()

      // Check if AI autocomplete is enabled
      if (!settings?.enabled) {
        return { items: [] }
      }

      const code = model.getValue()

      // Don't trigger on empty editor
      if (!code.trim()) {
        return { items: [] }
      }

      // Clear any existing debounce timer
      if (debounceTimer) {
        clearTimeout(debounceTimer)
        debounceTimer = null
      }

      // Debounce the request
      await new Promise<void>((resolve) => {
        debounceTimer = setTimeout(resolve, settings.triggerDelay)
      })

      // Check if cancelled during debounce
      if (token.isCancellationRequested) {
        return { items: [] }
      }

      try {
        const cursorOffset = model.getOffsetAt(position)

        const result = await window.electronAPI.aiGetCompletion({
          code,
          cursorOffset,
          language: model.getLanguageId(),
          contextLines: settings.contextLines,
          maxTokens: settings.maxTokens
        })

        // For fast providers (OpenAI, Anthropic, Google), respect cancellation
        // For slower providers like Ollama, show result anyway since user is waiting
        const provider = options.getProvider()
        if (provider !== 'ollama' && token.isCancellationRequested) {
          return { items: [] }
        }

        if (!result?.text) {
          return { items: [] }
        }

        return {
          items: [
            {
              insertText: result.text,
              range: new monaco.Range(
                position.lineNumber,
                position.column,
                position.lineNumber,
                position.column
              )
            }
          ]
        }
      } catch (error) {
        console.error('[AICompletion] Error getting completion:', error)
        return { items: [] }
      }
    },

    freeInlineCompletions: (_completions: Monaco.languages.InlineCompletions) => {
      // Clean up any pending debounce timer
      if (debounceTimer) {
        clearTimeout(debounceTimer)
        debounceTimer = null
      }
    },

    // Some Monaco versions call this instead of freeInlineCompletions
    disposeInlineCompletions: (_completions: Monaco.languages.InlineCompletions) => {
      if (debounceTimer) {
        clearTimeout(debounceTimer)
        debounceTimer = null
      }
    }
  } as Monaco.languages.InlineCompletionsProvider
}
