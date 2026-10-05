export type LedgerState = 'pending' | 'denied' | 'written' | 'migrated' | 'rolledBack'

interface Entry {
  id: string
  name: string
  source: string
  state: LedgerState
  path: string | null
  replacesFile: string | null // the file this proposal may overwrite
}

// The last migration proposal of each conversation: what a new one diffs against and may replace
const byConversation = new Map<string, Entry>()

export const migrationLedger = {
  last(conversationId: string): Entry | undefined {
    return byConversation.get(conversationId)
  },

  propose(
    conversationId: string,
    entry: { id: string; name: string; source: string }
  ): { previous: string | null; replacesFile: string | null } {
    const prev = byConversation.get(conversationId)
    const open =
      prev && (prev.state === 'pending' || prev.state === 'denied' || prev.state === 'written')
    const previous = open ? prev.source : null
    const replacesFile = prev?.state === 'written' ? prev.path : null
    byConversation.set(conversationId, { ...entry, state: 'pending', path: null, replacesFile })
    return { previous, replacesFile }
  },

  settle(conversationId: string, id: string, state: LedgerState, path: string | null): void {
    const e = byConversation.get(conversationId)
    if (e && e.id === id) Object.assign(e, { state, path })
  },

  markPath(path: string, state: LedgerState): void {
    for (const e of byConversation.values()) if (e.path === path) e.state = state
  },

  mayReplace(conversationId: string, path: string): boolean {
    return byConversation.get(conversationId)?.replacesFile === path
  },

  clear(): void {
    byConversation.clear()
  }
}
