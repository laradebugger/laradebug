import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { MosaicLayout, PanelId, StackPanelId, RunOrigin } from '@shared/types'
import { DEFAULT_MOSAIC_LAYOUT } from '@shared/types'
import type { PanelState } from '../components/Mosaic/panelState'

export type TraceTarget =
  | { kind: 'block'; index: number }
  | { kind: 'queries' | 'requests'; line: number; block: number | null }
  | { kind: 'line'; line: number }

export interface Trace {
  target: TraceTarget
  at: number
}

const SAVE_DELAY = 300
const MIN_WEIGHT = 0.25

function defaultLayout(): MosaicLayout {
  return {
    collapsed: { ...DEFAULT_MOSAIC_LAYOUT.collapsed },
    sizes: { ...DEFAULT_MOSAIC_LAYOUT.sizes },
    split: DEFAULT_MOSAIC_LAYOUT.split
  }
}

/**
 * Per-project layout of the five capture panels (persisted), plus what is
 * transient: the expanded panel, the trace being followed and the hovered origin.
 */
export const useMosaicStore = defineStore('mosaic', () => {
  const layouts = ref<Map<string, MosaicLayout>>(new Map())
  const expanded = ref<PanelId | null>(null)
  const trace = ref<Trace | null>(null)
  const hover = ref<RunOrigin | null>(null)
  // What each panel's chrome resolved its state to, so the layout can place handles between open panels
  const states = ref<Record<PanelId, PanelState>>({
    output: 'empty',
    queries: 'empty',
    requests: 'empty',
    logs: 'empty',
    dumps: 'empty'
  })
  // A capture panel (not Output) has had rows since the last clear-all or project switch: the
  // capture column then stays, so a run that captures nothing does not hide it again
  const captured = ref(false)
  let saveTimer: ReturnType<typeof setTimeout> | null = null

  function layout(projectId: string): MosaicLayout {
    let current = layouts.value.get(projectId)
    if (!current) {
      current = defaultLayout()
      layouts.value.set(projectId, current)
    }
    return current
  }

  function scheduleSave(projectId: string) {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = null
      const current = layouts.value.get(projectId)
      if (current) {
        void window.electronAPI.saveLayout(projectId, JSON.parse(JSON.stringify(current)))
      }
    }, SAVE_DELAY)
  }

  function setCollapsed(projectId: string, id: PanelId, collapsed: boolean) {
    layout(projectId).collapsed[id] = collapsed
    scheduleSave(projectId)
  }

  function toggleCollapsed(projectId: string, id: PanelId) {
    setCollapsed(projectId, id, !layout(projectId).collapsed[id])
  }

  function expand(id: PanelId) {
    expanded.value = id
  }

  function restore() {
    expanded.value = null
  }

  // Dragging the handle between a and b moves weight from b to a; neither goes below the minimum
  function resize(projectId: string, a: StackPanelId, b: StackPanelId, delta: number) {
    const sizes = layout(projectId).sizes
    const total = sizes[a] + sizes[b]
    const next = Math.min(total - MIN_WEIGHT, Math.max(MIN_WEIGHT, sizes[a] + delta))
    sizes[a] = next
    sizes[b] = total - next
    scheduleSave(projectId)
  }

  function setSplit(projectId: string, pct: number) {
    layout(projectId).split = Math.min(80, Math.max(20, pct))
    scheduleSave(projectId)
  }

  function reset(projectId: string) {
    layouts.value.set(projectId, defaultLayout())
    expanded.value = null
    scheduleSave(projectId)
  }

  function follow(target: TraceTarget) {
    trace.value = { target, at: Date.now() }
  }

  function clearTrace() {
    trace.value = null
  }

  function setHover(origin: RunOrigin | null) {
    hover.value = origin
  }

  function reportState(id: PanelId, state: PanelState) {
    states.value[id] = state
    if (id !== 'output' && (state === 'open' || state === 'collapsed')) captured.value = true
  }

  function forgetCaptures() {
    captured.value = false
  }

  async function load(projectId: string) {
    const stored = await window.electronAPI.getLayout(projectId)
    if (stored) layouts.value.set(projectId, stored)
  }

  async function switchProject(projectId: string) {
    expanded.value = null
    hover.value = null
    trace.value = null
    captured.value = false
    await load(projectId)
  }

  return {
    layouts,
    expanded,
    captured,
    forgetCaptures,
    trace,
    hover,
    states,
    layout,
    setCollapsed,
    toggleCollapsed,
    expand,
    restore,
    resize,
    setSplit,
    reset,
    follow,
    clearTrace,
    setHover,
    reportState,
    load,
    switchProject
  }
})
