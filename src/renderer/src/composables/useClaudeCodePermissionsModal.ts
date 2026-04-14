import { ref } from 'vue'

const show = ref(false)
let resolver: (() => void) | null = null

/**
 * Opens the Claude Code permissions modal and returns a promise that
 * resolves once the user dismisses it. Also serves as the shared state
 * read by the modal component mounted in AIAssistantPanel.
 */
export function useClaudeCodePermissionsModal(): {
  show: typeof show
  open: () => Promise<void>
  close: () => void
} {
  function open(): Promise<void> {
    if (show.value && resolver) {
      // Already open — return a fresh promise chained to the existing one.
      return new Promise((r) => {
        const prev = resolver
        resolver = () => {
          prev?.()
          r()
        }
      })
    }
    show.value = true
    return new Promise((r) => {
      resolver = r
    })
  }

  function close(): void {
    show.value = false
    resolver?.()
    resolver = null
  }

  return { show, open, close }
}
