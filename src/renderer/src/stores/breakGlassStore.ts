import { defineStore } from 'pinia'
import { ref } from 'vue'
import { notify } from './noticeStore'

export const formatLeft = (s: number): string =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

// Break glass per project as main holds it; a 1 s tick while any is on, for the countdown
export const useBreakGlassStore = defineStore('breakGlass', () => {
  const until = ref<Record<string, number>>({})
  const now = ref(Date.now())
  let listening = false
  let ticker: ReturnType<typeof setInterval> | null = null

  function tick(): void {
    const any = Object.keys(until.value).length > 0
    if (any && !ticker) ticker = setInterval(() => (now.value = Date.now()), 1000)
    if (!any && ticker) {
      clearInterval(ticker)
      ticker = null
    }
    now.value = Date.now()
  }
  function set(projectPath: string, u: number | null): void {
    const next = { ...until.value }
    if (u === null) delete next[projectPath]
    else next[projectPath] = u
    until.value = next
    tick()
  }
  async function ensureListeners(): Promise<void> {
    if (listening) return
    listening = true
    window.electronAPI.onBreakGlassChanged((c) => set(c.projectPath, c.until))
    window.electronAPI.onBreakGlassLogFailed((message) => notify({ kind: 'warning', message }))
    until.value = await window.electronAPI.breakGlassStatus()
    tick()
  }
  function left(projectPath: string): number {
    const u = until.value[projectPath]
    return u ? Math.max(0, Math.ceil((u - now.value) / 1000)) : 0
  }
  async function start(projectPath: string, minutes: number, name: string): Promise<void> {
    set(projectPath, await window.electronAPI.breakGlassStart(projectPath, minutes, name))
  }
  async function extend(projectPath: string): Promise<void> {
    set(projectPath, await window.electronAPI.breakGlassExtend(projectPath))
  }
  async function end(projectPath: string): Promise<void> {
    await window.electronAPI.breakGlassEnd(projectPath)
    set(projectPath, null)
  }
  return { until, now, ensureListeners, left, start, extend, end }
})
