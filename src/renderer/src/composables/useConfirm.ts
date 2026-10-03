import { shallowRef, readonly } from 'vue'

/**
 * In-app replacement for window.confirm(). `ask()` resolves with the user's
 * answer once ConfirmModal (mounted once in MainLayout) has shown the request.
 * Requests made while one is open wait their turn.
 */
export interface ConfirmOptions {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  // Styles the confirm button as dangerous (red) instead of the accent colour
  destructive?: boolean
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (answer: boolean) => void
}

const queue: PendingConfirm[] = []
const current = shallowRef<PendingConfirm | null>(null)

function showNext(): void {
  current.value = queue.shift() ?? null
}

export function useConfirm() {
  function ask(options: ConfirmOptions): Promise<boolean> {
    return new Promise((resolve) => {
      queue.push({ ...options, resolve })
      if (!current.value) showNext()
    })
  }

  function answer(result: boolean): void {
    const pending = current.value
    if (!pending) return
    current.value = null
    pending.resolve(result)
    showNext()
  }

  return { current: readonly(current), ask, answer }
}
