export type LedgerState = 'pending' | 'denied' | 'written' | 'migrated' | 'rolledBack'

interface Entry {
  id: string
  name: string
  source: string
  state: LedgerState
  path: string | null
  // the file this proposal may overwrite, and the source the replaced proposal wrote there
  replaces: { path: string; source: string } | null
}

// The last proposal of each name in each conversation. A proposal with the same name is a revision:
// it diffs against the last one and may overwrite the file that one wrote; another name stands apart
const byConversation = new Map<string, Map<string, Entry>>()

const names = (conversationId: string): Map<string, Entry> => {
  let m = byConversation.get(conversationId)
  if (!m) byConversation.set(conversationId, (m = new Map()))
  return m
}

export const migrationLedger = {
  last(conversationId: string, name: string): Entry | undefined {
    return byConversation.get(conversationId)?.get(name)
  },

  propose(
    conversationId: string,
    entry: { id: string; name: string; source: string }
  ): { previous: string | null; replacesFile: string | null; supersedes: string | null } {
    const prev = names(conversationId).get(entry.name)
    const open =
      prev && (prev.state === 'pending' || prev.state === 'denied' || prev.state === 'written')
    const replaces =
      prev?.state === 'written' && prev.path ? { path: prev.path, source: prev.source } : null
    names(conversationId).set(entry.name, { ...entry, state: 'pending', path: null, replaces })
    return {
      previous: open ? prev.source : null,
      replacesFile: replaces?.path ?? null,
      supersedes: prev?.state === 'pending' ? prev.id : null
    }
  },

  settle(conversationId: string, id: string, state: LedgerState, path: string | null): void {
    for (const e of byConversation.get(conversationId)?.values() ?? []) {
      if (e.id === id) Object.assign(e, { state, path })
    }
  },

  /** Migrate and Roll back, by path; a migrated file is never replaced, so its grants go */
  markPath(path: string, state: LedgerState): void {
    for (const m of byConversation.values()) {
      for (const e of m.values()) {
        if (e.path === path) e.state = state
        if (state === 'migrated' && e.replaces?.path === path) e.replaces = null
      }
    }
  },

  /** The source the replaced proposal wrote to `path`, when a pending proposal may overwrite it */
  mayReplace(conversationId: string, path: string): { source: string } | null {
    for (const e of byConversation.get(conversationId)?.values() ?? []) {
      if (e.replaces?.path === path) return { source: e.replaces.source }
    }
    return null
  },

  /**
   * A thread restored from disk: its written and migrated cards are the last proposal of their
   * name again, so a revision after a restart overwrites the same file rather than adding one
   */
  restore(
    conversationId: string,
    cards: {
      id: string
      state: string
      path: string | null
      request: { name: string; source: string }
    }[]
  ): void {
    for (const card of cards) {
      if (card.state !== 'written' && card.state !== 'migrated' && card.state !== 'rolledBack')
        continue
      names(conversationId).set(card.request.name, {
        id: card.id,
        name: card.request.name,
        source: card.request.source,
        state: card.state,
        path: card.path,
        replaces: null
      })
    }
  },

  clear(): void {
    byConversation.clear()
  }
}
