import { defineStore } from 'pinia'
import { effectScope, ref, watch } from 'vue'
import type { ConversationSummary, SavedConversation } from '@shared/types'
import { useAIStore } from './aiStore'
import { useProjectStore } from './projectStore'
import { notify } from './noticeStore'

// The assistant's threads per project: saved after each turn and card change, the latest back on
// project open; the History list reads and acts on them. One set of watchers for the whole app.
export const useConversationsStore = defineStore('conversations', () => {
  const list = ref<ConversationSummary[]>([])
  const owner = ref<string | null>(null) // the project the open thread belongs to
  let started = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let warned = false
  // Each switch, open or start takes a number; a load that a newer one overtook is dropped
  let generation = 0
  // What a send waits for: the switch, open or start in progress
  let pending: Promise<void> = Promise.resolve()
  // The thread's content as last restored or saved: nothing new, nothing to save
  let baseline: string | null = null

  // History is a convenience: when the store cannot be read, the assistant works without it
  async function listFor(projectId: string): Promise<ConversationSummary[]> {
    try {
      const rows = await window.electronAPI.conversationsList(projectId)
      return Array.isArray(rows) ? rows : []
    } catch {
      return []
    }
  }
  async function loadOne(projectId: string, id: string): Promise<SavedConversation | null> {
    try {
      return (await window.electronAPI.conversationsLoad(projectId, id)) ?? null
    } catch {
      return null
    }
  }

  function contentSig(): string {
    const ai = useAIStore()
    const last = ai.messages[ai.messages.length - 1]
    return [
      ai.conversationId,
      ai.messages.length,
      last?.id ?? '',
      last?.content.length ?? 0,
      Object.values(ai.migrations)
        .map((m) => `${m.id}:${m.state}:${m.path}`)
        .join(',')
    ].join('|')
  }

  async function refresh(): Promise<void> {
    list.value = owner.value ? await listFor(owner.value) : []
  }

  /**
   * Save the open thread now, under its own project; never empty, never unchanged. A timed save
   * skips a turn in progress; leaving the thread (switch, open, new) saves it anyway
   */
  async function flush(leaving = false): Promise<void> {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    const ai = useAIStore()
    if (!owner.value || (!leaving && (ai.isWaiting || ai.isStreaming))) return
    const sig = contentSig()
    if (sig === baseline) return
    const snap = ai.snapshot(owner.value)
    if (!snap) return
    try {
      await window.electronAPI.conversationsSave(snap)
      baseline = sig
      await refresh()
    } catch (e) {
      if (!warned) {
        warned = true
        notify({
          kind: 'warning',
          message: `The conversation was not saved: ${e instanceof Error ? e.message : String(e)}`
        })
      }
    }
  }

  function schedule(): void {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void flush(), 500)
  }

  function clearBackend(id: string | null): void {
    if (id) window.electronAPI.aiClearConversation(id)?.catch?.(() => {})
  }

  /**
   * The project's latest thread, taken only if no newer switch started meanwhile; the owner changes
   * with what is on screen. With none saved: a new conversation when leaving another project's
   * thread (`fresh`), else the conversation on screen stays
   */
  async function openLatest(
    projectId: string | null,
    fresh: boolean,
    ticket: number
  ): Promise<void> {
    const rows = projectId ? await listFor(projectId) : []
    const saved = projectId && rows[0] ? await loadOne(projectId, rows[0].id) : null
    if (ticket !== generation) return
    const ai = useAIStore()
    owner.value = projectId
    list.value = rows
    if (saved) ai.restore(saved)
    else if (fresh) ai.newConversation()
    else ai.ensureConversation() // keep what is on screen (a chip added meanwhile); just an id
    baseline = saved ? contentSig() : null
    if (rows[0] && !saved && projectId) list.value = await listFor(projectId)
  }

  async function switchTo(projectId: string | null, ticket: number): Promise<void> {
    const ai = useAIStore()
    const previous = ai.conversationId
    await flush(true)
    if (ticket !== generation) return
    clearBackend(previous)
    await openLatest(projectId, true, ticket)
  }

  function ensure(): Promise<void> {
    if (started) return pending
    started = true
    const ai = useAIStore()
    const projectStore = useProjectStore()
    // Detached: the watchers belong to the app, not to the component that first asked
    effectScope(true).run(() => {
      // A turn that ends, or a card that changes: save soon
      watch(
        () => (ai.isWaiting || ai.isStreaming ? null : contentSig()),
        (sig, before) => {
          if (sig !== null && sig !== before) schedule()
        }
      )
      // Another project: this thread is saved under its own project first, then that one's latest
      watch(
        () => projectStore.activeProjectId,
        (id, old) => {
          if (id === old) return
          pending = switchTo(id ?? null, ++generation)
        }
      )
    })
    pending = openLatest(projectStore.activeProjectId ?? null, false, ++generation)
    return pending
  }

  /** What a send waits for: a switch, open or start still loading */
  function settled(): Promise<void> {
    return pending
  }

  async function open(id: string): Promise<void> {
    const ai = useAIStore()
    if (!owner.value || id === ai.conversationId) return
    const ticket = ++generation
    const projectId = owner.value
    pending = (async () => {
      await flush(true)
      const previous = ai.conversationId
      const saved = await loadOne(projectId, id)
      if (ticket !== generation) return
      if (saved) {
        clearBackend(previous)
        ai.restore(saved)
        baseline = contentSig()
      } else {
        notify({
          kind: 'warning',
          message: 'That conversation could not be read; it was removed from the list'
        })
      }
      await refresh()
    })()
    await pending
  }

  /**
   * New conversation: the current one's snapshot is taken and sent first (main reads its Claude
   * Code session as the save arrives), then the screen switches at once and the backend is cleared
   */
  async function startNew(): Promise<void> {
    const ai = useAIStore()
    const previous = ai.conversationId
    const saving = flush(true)
    clearBackend(previous)
    ai.newConversation()
    baseline = null
    await saving
  }

  /** The open thread is left first: its turn stopped, no save pending, a new one on screen */
  function leaveIfOpen(ids: string[] | 'all'): void {
    const ai = useAIStore()
    if (ids !== 'all' && !ids.includes(ai.conversationId ?? '')) return
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    clearBackend(ai.conversationId)
    ai.newConversation()
    baseline = null
  }

  async function remove(id: string): Promise<void> {
    if (!owner.value) return
    const projectId = owner.value
    leaveIfOpen([id])
    try {
      await window.electronAPI.conversationsRemove(projectId, id)
    } catch (e) {
      notify({
        kind: 'error',
        message: `The conversation was not deleted: ${e instanceof Error ? e.message : String(e)}`
      })
    }
    await refresh()
  }

  async function removeAll(): Promise<void> {
    if (!owner.value) return
    const projectId = owner.value
    leaveIfOpen('all')
    try {
      await window.electronAPI.conversationsRemoveAll(projectId)
    } catch (e) {
      notify({
        kind: 'error',
        message: `The conversations were not deleted: ${e instanceof Error ? e.message : String(e)}`
      })
    }
    await refresh()
  }

  return { list, owner, ensure, settled, flush, open, startNew, remove, removeAll, refresh }
})
