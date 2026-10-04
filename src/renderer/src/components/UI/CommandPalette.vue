<script setup lang="ts">
import { computed, watch, nextTick } from 'vue'
import { Search } from 'lucide-vue-next'
import BaseModal from './BaseModal.vue'
import { usePalette, type GroupId } from '../../composables/usePalette'

// One search window for files, snippets, projects, history and captures.
// Opened pinned to a group by its shortcut; Backspace on an empty query unpins.
const palette = usePalette()
const { state, rows, providers } = palette
const listId = 'palette-list'

const pinned = computed(() => providers.value.find((p) => p.id === state.value.group) ?? null)
const placeholder = computed(
  () => pinned.value?.placeholder ?? 'Search files, snippets, projects, history and captures…'
)
const label = (g: GroupId): string => providers.value.find((p) => p.id === g)?.label ?? g
const optionId = (i: number): string => `palette-option-${i}`
const activeId = computed(() => (rows.value.length ? optionId(state.value.selected) : undefined))
const empty = computed(
  () => rows.value.length === 0 && (pinned.value?.emptyText ?? 'Nothing matches')
)

function onKeydown(e: KeyboardEvent): void {
  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault()
      palette.move(1)
      break
    case 'ArrowUp':
      e.preventDefault()
      palette.move(-1)
      break
    case 'Home':
      e.preventDefault()
      palette.move('home')
      break
    case 'End':
      e.preventDefault()
      palette.move('end')
      break
    case 'Tab':
      e.preventDefault()
      palette.pinNext(e.shiftKey ? -1 : 1)
      break
    case 'Enter':
      e.preventDefault()
      palette.activate({ alt: e.altKey, meta: e.metaKey || e.ctrlKey })
      break
    case 'Backspace':
      if (state.value.query === '' && state.value.group) {
        e.preventDefault()
        palette.pin(null)
      }
      break
  }
}

watch(
  () => state.value.selected,
  async (i) => {
    await nextTick()
    document.getElementById(optionId(i))?.scrollIntoView({ block: 'nearest' })
  }
)

function groupStart(i: number): boolean {
  return i === 0 || rows.value[i - 1].group !== rows.value[i].group
}
</script>

<template>
  <BaseModal
    :open="state.open"
    title="Search"
    size="md"
    anchor="top"
    initial-focus="input"
    @close="palette.close()"
  >
    <template #header>
      <button
        v-if="pinned"
        data-test="chip"
        type="button"
        class="flex h-5 flex-none items-center gap-1 rounded px-1.5 text-[10px] font-medium uppercase tracking-[.06em] theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        title="Show every group (Backspace)"
        @click="palette.pin(null)"
      >
        {{ pinned.label }}
      </button>
      <Search class="h-3.5 w-3.5 flex-none theme-text-muted" />
      <input
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="rows.length > 0"
        :aria-controls="listId"
        :aria-activedescendant="activeId"
        :value="state.query"
        :placeholder="placeholder"
        class="h-7 min-w-0 flex-1 bg-transparent text-sm theme-text-primary placeholder:theme-text-muted focus:outline-none"
        @input="palette.setQuery(($event.target as HTMLInputElement).value)"
        @keydown="onKeydown"
      />
      <span class="flex-none text-[11px] theme-text-muted">Tab · next group</span>
    </template>

    <div :id="listId" role="listbox" class="max-h-[60vh] overflow-auto py-1">
      <template
        v-for="(row, i) in rows"
        :key="'more' in row ? `more-${row.group}` : `${row.group}-${row.item.id}`"
      >
        <div
          v-if="groupStart(i) && !pinned"
          role="presentation"
          class="px-3 pb-0.5 pt-2 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted"
        >
          {{ label(row.group) }}
        </div>
        <div
          :id="optionId(i)"
          role="option"
          :aria-selected="i === state.selected"
          class="flex h-[30px] cursor-pointer items-center gap-2 px-3 text-[12.5px]"
          :class="i === state.selected ? 'theme-bg-tertiary theme-text-primary' : 'theme-text-secondary'"
          :style="i === state.selected ? { boxShadow: 'inset 2px 0 0 var(--accent-color)' } : {}"
          @mousemove="state.selected = i"
          @click="palette.activate({ alt: $event.altKey, meta: $event.metaKey || $event.ctrlKey })"
        >
          <template v-if="'more' in row">
            <span class="theme-text-muted">{{ row.more }} more in {{ label(row.group) }}</span>
          </template>
          <template v-else>
            <component
              :is="row.item.icon"
              v-if="row.item.icon"
              class="h-3.5 w-3.5 flex-none theme-text-muted"
            />
            <span class="truncate">{{ row.item.title }}</span>
            <span v-if="row.item.subtitle" class="truncate text-[11px] theme-text-muted">
              {{ row.item.subtitle }}
            </span>
            <span
              v-if="row.item.hint"
              class="ml-auto flex-none font-mono text-[11px] theme-text-muted"
            >
              {{ row.item.hint }}
            </span>
          </template>
        </div>
      </template>
      <div v-if="empty" class="px-3 py-6 text-center text-xs theme-text-muted">{{ empty }}</div>
    </div>

    <template #footer>
      <span class="mr-auto text-[11px] theme-text-muted">↵ open · ⌥↵ secondary · ⌫ all groups</span>
    </template>
  </BaseModal>
</template>
