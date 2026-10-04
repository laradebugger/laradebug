<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { Table2, Code2, Activity, X, Plus, Pin, PinOff } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import { tabTitle, editCount, type DbTab } from '../../stores/database/tabs'
import BaseModal from '../UI/BaseModal.vue'
import ContextMenu, { type ContextMenuItem } from '../UI/ContextMenu.vue'

// One tab per open table, SQL tabs, and + for a new one; the active tab scrolls into view
const databaseStore = useDatabaseStore()
const rowRef = ref<HTMLElement | null>(null)
const plusButton = ref<HTMLElement | null>(null)
const plusOpen = ref(false)

const icon = (tab: DbTab) => (tab.kind === 'table' ? Table2 : tab.kind === 'sql' ? Code2 : Activity)
const hasActivity = computed(() => databaseStore.tabs.some((t) => t.kind === 'activity'))

watch(
  () => databaseStore.activeTabId,
  async () => {
    await nextTick()
    rowRef.value
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' })
  }
)

// Closing a tab removes the element that had focus; focus stays in the drawer, not on body
async function close(id: string) {
  await databaseStore.closeTab(id)
  await nextTick()
  if (document.activeElement && document.activeElement !== document.body) return
  const panel = rowRef.value?.closest<HTMLElement>('[data-test="database-panel"]') ?? rowRef.value
  panel?.focus()
}

function onMiddleClick(event: MouseEvent, id: string) {
  if (event.button === 1) {
    event.preventDefault()
    void close(id)
  }
}

const menu = ref<{ x: number; y: number; tab: DbTab } | null>(null)
function openMenu(event: MouseEvent, tab: DbTab) {
  event.preventDefault()
  menu.value = { x: event.clientX, y: event.clientY, tab }
}
const menuItems = computed<ContextMenuItem[]>(() => {
  const tab = menu.value?.tab
  if (!tab) return []
  const items: ContextMenuItem[] = [
    { label: 'Close', icon: X, action: () => void close(tab.id) },
    { label: 'Close others', action: () => void databaseStore.closeOtherTabs(tab.id) }
  ]
  if (tab.kind === 'table') {
    const isPinned = databaseStore.pinned.includes(tab.table)
    items.push({
      label: isPinned ? 'Unpin table' : 'Pin table',
      icon: isPinned ? PinOff : Pin,
      separator: true,
      action: () => databaseStore.togglePin(tab.table)
    })
  }
  return items
})

function newSql() {
  plusOpen.value = false
  databaseStore.openSql()
}
function newActivity() {
  plusOpen.value = false
  databaseStore.openActivity()
}
</script>

<template>
  <div
    ref="rowRef"
    role="tablist"
    tabindex="-1"
    class="flex h-[30px] flex-none outline-none items-stretch overflow-x-auto border-b theme-border theme-bg-secondary text-xs [scrollbar-width:none]"
  >
    <button
      v-for="tab in databaseStore.tabs"
      :key="tab.id"
      data-test="db-tab"
      type="button"
      role="tab"
      :aria-selected="tab.id === databaseStore.activeTabId"
      class="group flex flex-none items-center gap-2 border-b-2 px-3.5"
      :class="
        tab.id === databaseStore.activeTabId
          ? 'border-[var(--accent-color)] theme-text-primary'
          : 'border-transparent theme-text-secondary hover:theme-text-primary'
      "
      @click="databaseStore.activateTab(tab.id)"
      @mousedown="onMiddleClick($event, tab.id)"
      @contextmenu="openMenu($event, tab)"
    >
      <component
        :is="icon(tab)"
        class="h-3 w-3 flex-none"
        :class="tab.kind === 'sql' ? 'theme-text-muted' : ''"
      />
      <span
        class="max-w-[220px] truncate"
        :class="tab.kind === 'sql' ? 'font-mono text-[11px]' : ''"
        >{{ tabTitle(tab) }}</span
      >
      <span
        v-if="editCount(tab)"
        class="rounded px-1.5 font-mono text-[10px] leading-4 theme-bg-tertiary theme-text-secondary"
      >
        {{ editCount(tab) }} {{ editCount(tab) === 1 ? 'edit' : 'edits' }}
      </span>
      <span
        data-test="close-tab"
        role="button"
        aria-label="Close tab"
        class="-mr-1 grid h-4 w-4 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
        :class="tab.id === databaseStore.activeTabId ? '' : 'opacity-0 group-hover:opacity-100'"
        @click.stop="close(tab.id)"
      >
        <X class="h-3 w-3" />
      </span>
    </button>
    <button
      ref="plusButton"
      data-test="new-tab"
      type="button"
      class="grid w-8 flex-none place-items-center theme-text-muted hover:theme-text-primary"
      title="New tab"
      :aria-expanded="plusOpen"
      @click="plusOpen = true"
    >
      <Plus class="h-3.5 w-3.5" />
    </button>
    <BaseModal
      v-if="plusOpen"
      :open="plusOpen"
      title="New tab"
      size="xs"
      :anchor-el="plusButton"
      @close="plusOpen = false"
    >
      <div class="p-1.5" role="menu">
        <button
          data-test="new-sql"
          type="button"
          role="menuitem"
          class="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:theme-bg-hover"
          @click="newSql"
        >
          <Code2 class="h-3.5 w-3.5 theme-text-muted" /> SQL query
        </button>
        <button
          data-test="new-activity"
          type="button"
          role="menuitem"
          class="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:theme-bg-hover disabled:opacity-40"
          :disabled="hasActivity"
          :title="hasActivity ? 'The Activity tab is open' : undefined"
          @click="newActivity"
        >
          <Activity class="h-3.5 w-3.5 theme-text-muted" /> Activity
        </button>
      </div>
    </BaseModal>
    <ContextMenu
      :show="menu !== null"
      :x="menu?.x ?? 0"
      :y="menu?.y ?? 0"
      :items="menuItems"
      @close="menu = null"
    />
  </div>
</template>
