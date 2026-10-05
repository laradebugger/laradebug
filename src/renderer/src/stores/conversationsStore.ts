import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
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

  async function refresh(): Promise<void> {
    list.value = owner.value ? await listFor(owner.value) : []
  }

  /**
   * Save the open thread now, under its own project; never empty. A timed save skips a turn in
   * progress; leaving the thread (switch, open, new) saves it anyway, as far as its messages go
   */
  async function flush(leaving = false): Promise<void> {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    const ai = useAIStore()
    if (!owner.value || (!leaving && (ai.isWaiting || ai.isStreaming))) return
    const snap = ai.snapshot(owner.value)
    if (!snap) return
    try {
      await window.electronAPI.conversationsSave(snap)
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

  /**
   * The project's latest thread. With none saved: a new conversation when leaving another
   * project's thread (`fresh`), else the conversation already on screen stays
   */
  async function openLatest(projectId: string | null, fresh: boolean): Promise<void> {
    const ai = useAIStore()
    owner.value = projectId
    const rows = projectId ? await listFor(projectId) : []
    list.value = rows
    const saved = projectId && rows[0] ? await loadOne(projectId, rows[0].id) : null
    if (saved) ai.restore(saved)
    else if (fresh) ai.newConversation()
    else ai.ensureConversation() // keep what is on screen (a chip added meanwhile); just an id
    if (rows[0] && !saved) await refresh()
  }

  async function ensure(): Promise<void> {
    if (started) return
    started = true
    const ai = useAIStore()
    const projectStore = useProjectStore()
    // A turn that ends, or a card that changes: save soon
    watch(
      () =>
        ai.isWaiting || ai.isStreaming
          ? null
          : `${ai.messages.length}|${Object.values(ai.migrations)
              .map((m) => `${m.id}:${m.state}:${m.path}`)
              .join(',')}`,
      (sig, before) => {
        if (sig !== null && sig !== before) schedule()
      }
    )
    // Another project: this thread is saved under its own project first, then that one's latest
    watch(
      () => projectStore.activeProjectId,
      async (id, old) => {
        if (id === old) return
        const previous = ai.conversationId
        await flush(true)
        if (previous) window.electronAPI.aiClearConversation(previous).catch(() => {})
        await openLatest(id ?? null, true)
      }
    )
    await openLatest(projectStore.activeProjectId ?? null, false)
  }

  async function open(id: string): Promise<void> {
    const ai = useAIStore()
    if (!owner.value || id === ai.conversationId) return
    await flush(true)
    const previous = ai.conversationId
    const saved = await loadOne(owner.value, id)
    if (saved) {
      if (previous) window.electronAPI.aiClearConversation(previous).catch(() => {})
      ai.restore(saved)
    } else {
      notify({
        kind: 'warning',
        message: 'That conversation could not be read; it was removed from the list'
      })
    }
    await refresh()
  }

  /**
   * New conversation: the current one's snapshot is taken and sent first (main reads its Claude
   * Code session as the save arrives), then the screen switches at once and the backend is cleared
   */
  async function startNew(): Promise<void> {
    const ai = useAIStore()
    const previous = ai.conversationId
    const saving = flush(true)
    if (previous) window.electronAPI.aiClearConversation(previous)?.catch?.(() => {})
    ai.newConversation()
    await saving
  }

  async function remove(id: string): Promise<void> {
    if (!owner.value) return
    const ai = useAIStore()
    await window.electronAPI.conversationsRemove(owner.value, id)
    if (id === ai.conversationId) ai.newConversation()
    await refresh()
  }

  async function removeAll(): Promise<void> {
    if (!owner.value) return
    await window.electronAPI.conversationsRemoveAll(owner.value)
    useAIStore().newConversation()
    await refresh()
  }

  return { list, owner, ensure, flush, open, startNew, remove, removeAll, refresh }
})
