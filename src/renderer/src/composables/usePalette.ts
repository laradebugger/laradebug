import { ref, computed, readonly, type Ref, type ComputedRef, type Component } from 'vue'

/**
 * The command palette's state and keyboard model. Groups are providers that
 * wrap each search (files, snippets, projects, history, captures); the
 * CommandPalette component only renders what is here.
 */
export type GroupId = 'files' | 'snippets' | 'projects' | 'history' | 'captures' | 'commands'

export interface PaletteItem {
  id: string
  title: string
  subtitle?: string
  hint?: string
  icon?: Component
  /** A heading inside the group, shown where it changes (snippets: This project · Deployments) */
  section?: string
  /** A few lines shown under the selected row (snippets: the code) */
  preview?: string
}

export interface PaletteProvider {
  id: GroupId
  label: string
  placeholder: string
  emptyText: string
  search(
    query: string,
    signal: AbortSignal,
    filter?: string
  ): PaletteItem[] | Promise<PaletteItem[]>
  select(item: PaletteItem, mods: { alt: boolean; meta: boolean }): void
}

export interface PaletteGroupResult {
  group: GroupId
  items: PaletteItem[]
  more: number
}

export type PaletteRow = { group: GroupId; item: PaletteItem } | { group: GroupId; more: number }

export interface PaletteState {
  open: boolean
  group: GroupId | null
  query: string
  filter?: string
  selected: number
}

export const UNPINNED_LIMIT = 6
export const PINNED_LIMIT = 50
const DEBOUNCE = 60

const providers = ref<PaletteProvider[]>([])
const state = ref<PaletteState>({ open: false, group: null, query: '', selected: 0 })
const results = ref<PaletteGroupResult[]>([])
let sequence = 0
let timer: ReturnType<typeof setTimeout> | null = null
let controller: AbortController | null = null

const rows = computed<PaletteRow[]>(() => {
  const out: PaletteRow[] = []
  for (const r of results.value) {
    for (const item of r.items) out.push({ group: r.group, item })
    if (r.more > 0 && state.value.group === null) out.push({ group: r.group, more: r.more })
  }
  return out
})

async function run(): Promise<void> {
  const seq = ++sequence
  controller?.abort()
  controller = new AbortController()
  const { signal } = controller
  const active = state.value.group
    ? providers.value.filter((p) => p.id === state.value.group)
    : providers.value
  const limit = state.value.group ? PINNED_LIMIT : UNPINNED_LIMIT
  const settled = await Promise.all(
    active.map(async (p) => {
      try {
        const items = await p.search(state.value.query, signal, state.value.filter)
        return {
          group: p.id,
          items: items.slice(0, limit),
          more: Math.max(0, items.length - limit)
        }
      } catch {
        return { group: p.id, items: [], more: 0 }
      }
    })
  )
  // A slower answer to an older query must not overwrite the newer one
  if (seq !== sequence) return
  results.value = settled
  state.value.selected = 0
}

function schedule(): void {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void run()
  }, DEBOUNCE)
}

export function usePalette(): {
  open(opts?: { group?: GroupId; query?: string; filter?: string }): void
  close(): void
  register(provider: PaletteProvider): () => void
  providers: Readonly<Ref<PaletteProvider[]>>
  state: Ref<PaletteState>
  results: Ref<PaletteGroupResult[]>
  rows: ComputedRef<PaletteRow[]>
  setQuery(q: string): void
  pin(group: GroupId | null): void
  pinNext(dir: 1 | -1): void
  move(dir: 1 | -1 | 'home' | 'end'): void
  activate(mods: { alt: boolean; meta: boolean }): void
} {
  function open(opts: { group?: GroupId; query?: string; filter?: string } = {}): void {
    state.value = {
      open: true,
      group: opts.group ?? null,
      query: opts.query ?? '',
      filter: opts.filter,
      selected: 0
    }
    results.value = []
    schedule()
  }

  function close(): void {
    if (timer) clearTimeout(timer)
    timer = null
    controller?.abort()
    sequence++
    state.value = { open: false, group: null, query: '', selected: 0 }
    results.value = []
  }

  function register(provider: PaletteProvider): () => void {
    providers.value = [...providers.value.filter((p) => p.id !== provider.id), provider]
    return () => {
      providers.value = providers.value.filter((p) => p !== provider)
    }
  }

  function setQuery(q: string): void {
    state.value.query = q
    schedule()
  }

  function pin(group: GroupId | null): void {
    state.value.group = group
    schedule()
  }

  function pinNext(dir: 1 | -1): void {
    const ids = providers.value.map((p) => p.id)
    if (ids.length === 0) return
    const at = state.value.group ? ids.indexOf(state.value.group) : dir === 1 ? -1 : 0
    pin(ids[(at + dir + ids.length) % ids.length])
  }

  function move(dir: 1 | -1 | 'home' | 'end'): void {
    const last = rows.value.length - 1
    if (last < 0) return
    if (dir === 'home') state.value.selected = 0
    else if (dir === 'end') state.value.selected = last
    else state.value.selected = Math.min(last, Math.max(0, state.value.selected + dir))
  }

  function activate(mods: { alt: boolean; meta: boolean }): void {
    const row = rows.value[state.value.selected]
    if (!row) return
    if ('more' in row) {
      pin(row.group)
      return
    }
    const provider = providers.value.find((p) => p.id === row.group)
    close()
    provider?.select(row.item, mods)
  }

  return {
    open,
    close,
    register,
    providers: readonly(providers) as Readonly<Ref<PaletteProvider[]>>,
    state,
    results,
    rows,
    setQuery,
    pin,
    pinNext,
    move,
    activate
  }
}
