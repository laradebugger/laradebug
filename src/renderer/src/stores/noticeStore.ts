import { ref, computed, type ComputedRef } from 'vue'
import { defineStore } from 'pinia'

/**
 * One place for everything the app has to tell the user. A notice renders in
 * the NoticeBar of its scope when that panel is mounted, otherwise in the
 * NoticeLine at the top of the window.
 */
export type NoticeKind = 'success' | 'info' | 'warning' | 'error'
export type NoticeScope =
  | 'editor'
  | 'output'
  | 'queries'
  | 'requests'
  | 'dumps'
  | 'logs'
  | 'database'
  | 'assistant'
  | 'sidebar'
  | 'preferences'

export interface NoticeAction {
  label: string
  run: () => void | Promise<void>
}

export interface Notice {
  id: string
  kind: NoticeKind
  message: string
  /** The full breakdown behind a one-line message (output, a trace); shown under Details */
  detail?: string
  scope?: NoticeScope
  action?: NoticeAction
  timeout: number | null
}

export interface NoticeInput {
  id?: string
  kind: NoticeKind
  message: string
  detail?: string
  scope?: NoticeScope
  action?: NoticeAction
  timeout?: number | null
}

/** The scopes that belong to an open project; their notices go when it closes */
export const PROJECT_SCOPES: NoticeScope[] = [
  'editor',
  'output',
  'queries',
  'requests',
  'dumps',
  'logs',
  'database',
  'assistant',
  'sidebar'
]

const LINE_MAX = 3
const DEFAULT_TIMEOUT = 4000
let counter = 0

export const useNoticeStore = defineStore('notices', () => {
  const notices = ref<Notice[]>([])
  const mountedScopes = ref(new Set<NoticeScope>())
  const timers = new Map<string, ReturnType<typeof setTimeout>>()

  function clearTimer(id: string): void {
    const t = timers.get(id)
    if (t) clearTimeout(t)
    timers.delete(id)
  }

  function startTimer(n: Notice): void {
    clearTimer(n.id)
    if (n.timeout === null) return
    timers.set(
      n.id,
      setTimeout(() => dismiss(n.id), n.timeout)
    )
  }

  function dismiss(id: string): void {
    clearTimer(id)
    notices.value = notices.value.filter((n) => n.id !== id)
  }

  function inLine(n: Notice): boolean {
    return !n.scope || !mountedScopes.value.has(n.scope)
  }

  // Over the limit, the oldest passing notices go first; a persistent one (an error with Retry)
  // goes only when the line holds nothing else
  function trimLine(): void {
    const line = notices.value.filter(inLine)
    const extra = line.length - LINE_MAX
    if (extra <= 0) return
    const order = [
      ...line.filter((n) => n.timeout !== null),
      ...line.filter((n) => n.timeout === null)
    ]
    for (const old of order.slice(0, extra)) dismiss(old.id)
  }

  function notify(input: NoticeInput): string {
    const id = input.id ?? `notice-${++counter}`
    const timeout =
      input.timeout !== undefined
        ? input.timeout
        : input.kind === 'success' || input.kind === 'info'
          ? DEFAULT_TIMEOUT
          : null
    const notice: Notice = {
      id,
      kind: input.kind,
      message: input.message,
      detail: input.detail,
      scope: input.scope,
      action: input.action,
      timeout
    }
    const same = notices.value.findIndex((n) => n.id === id)
    if (same !== -1) {
      notices.value.splice(same, 1, notice)
    } else {
      if (notice.scope) {
        // one notice per scope: a newer one replaces what the bar shows
        for (const n of notices.value.filter((n) => n.scope === notice.scope)) dismiss(n.id)
      }
      notices.value.push(notice)
    }
    startTimer(notice)
    trimLine()
    return id
  }

  function clearScopes(scopes: NoticeScope[]): void {
    for (const n of notices.value.filter((n) => n.scope && scopes.includes(n.scope))) dismiss(n.id)
  }

  function pause(id: string): void {
    clearTimer(id)
  }

  function resume(id: string): void {
    const n = notices.value.find((n) => n.id === id)
    if (n) startTimer(n)
  }

  function claimScope(scope: NoticeScope): () => void {
    mountedScopes.value = new Set([...mountedScopes.value, scope])
    trimLine()
    return () => {
      const next = new Set(mountedScopes.value)
      next.delete(scope)
      mountedScopes.value = next
      trimLine()
    }
  }

  function forScope(scope: NoticeScope): ComputedRef<Notice | null> {
    return computed(() => {
      if (!mountedScopes.value.has(scope)) return null
      const mine = notices.value.filter((n) => n.scope === scope)
      return mine[mine.length - 1] ?? null
    })
  }

  const forLine = computed(() => notices.value.filter(inLine).slice(-LINE_MAX).reverse())

  return {
    notices,
    mountedScopes,
    notify,
    dismiss,
    clearScopes,
    pause,
    resume,
    claimScope,
    forScope,
    forLine
  }
})

export function notify(input: NoticeInput): string {
  return useNoticeStore().notify(input)
}
