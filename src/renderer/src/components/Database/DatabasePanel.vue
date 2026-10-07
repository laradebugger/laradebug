<script setup lang="ts">
import { ref, watch, onUnmounted } from 'vue'
import {
  X,
  RefreshCw,
  ChevronDown,
  Maximize2,
  Minimize2,
  Activity,
  Sparkles
} from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import ConnectionChip from './ConnectionChip.vue'
import TablesColumn from './TablesColumn.vue'
import TabsRow from './TabsRow.vue'
import DatabaseToolbar from './DatabaseToolbar.vue'
import DatabaseGrid from './DatabaseGrid.vue'
import GridFooter from './GridFooter.vue'
import SqlTab from './SqlTab.vue'
import ActivityTab from './ActivityTab.vue'
import RowInspectorModal from './RowInspectorModal.vue'
import NoticeBar from '../UI/NoticeBar.vue'
import AssistantPanel from '../Assistant/AssistantPanel.vue'
import { useAIStore } from '../../stores/aiStore'

// The drawer: a 34 px header (the connection chip, refresh, collapse, expand, close), then the
// tables column beside the tabs and the active tab's content. View and sizes live in the store.
const emit = defineEmits<{
  close: []
}>()

const databaseStore = useDatabaseStore()
const aiStore = useAIStore()

const bodyRef = ref<HTMLDivElement | null>(null)
const tablesColumn = ref<InstanceType<typeof TablesColumn> | null>(null)
const isResizing = ref(false)

// The store follows the project and target itself; the panel loads the connection and the
// tables while it is open, and again when they change
watch(
  () => databaseStore.connectionContext,
  async (ctx) => {
    if (!ctx) return
    await databaseStore.loadConnectionInfo()
    await databaseStore.loadTables()
    await databaseStore.loadAvailableConnections()
  },
  { immediate: true }
)

// The assistant docked here: a right column, as wide as the store says, dragged from its left edge
function dockAssistant() {
  databaseStore.setAssistantDock('drawer')
  aiStore.openPanel()
  aiStore.requestFocus()
}
const resizingAssistant = ref(false)
function startAssistantResize(e: MouseEvent) {
  e.preventDefault()
  resizingAssistant.value = true
  const onMove = (ev: MouseEvent) => {
    if (!bodyRef.value) return
    databaseStore.setAssistantWidth(bodyRef.value.getBoundingClientRect().right - ev.clientX)
  }
  const onUp = () => {
    resizingAssistant.value = false
    document.removeEventListener('mousemove', onMove)
    document.removeEventListener('mouseup', onUp)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }
  document.addEventListener('mousemove', onMove)
  document.addEventListener('mouseup', onUp)
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}

function handleClose() {
  databaseStore.closePanel()
  emit('close')
}

// The tables column's width: dragged, clamped and remembered by the store
function startResize(e: MouseEvent) {
  e.preventDefault()
  isResizing.value = true
  document.addEventListener('mousemove', onResize)
  document.addEventListener('mouseup', stopResize)
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}

function onResize(e: MouseEvent) {
  if (!isResizing.value || !bodyRef.value) return
  databaseStore.setColumnWidth(e.clientX - bodyRef.value.getBoundingClientRect().left)
}

function stopResize() {
  isResizing.value = false
  document.removeEventListener('mousemove', onResize)
  document.removeEventListener('mouseup', stopResize)
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
}

onUnmounted(() => {
  stopResize()
})

defineExpose({ focusFilter: () => tablesColumn.value?.focusFilter() })
</script>

<template>
  <div
    data-test="database-panel"
    tabindex="-1"
    class="flex h-full flex-col overflow-hidden theme-bg-primary outline-none"
  >
    <div
      data-test="database-header"
      class="flex h-[var(--panel-header)] flex-none items-center gap-2.5 border-b theme-border px-3 theme-bg-secondary"
    >
      <span class="text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted"
        >Database</span
      >
      <ConnectionChip />
      <button
        data-test="open-activity"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded px-2 text-xs theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
        :class="{
          'theme-bg-tertiary theme-accent': databaseStore.activeTab?.kind === 'activity'
        }"
        title="What changed across the database in a range"
        @click="databaseStore.openActivity()"
      >
        <Activity class="h-3.5 w-3.5" /> Activity
      </button>
      <button
        v-if="!(databaseStore.assistantDock === 'drawer' && aiStore.showPanel)"
        data-test="dock-assistant"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded px-2 text-xs theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
        title="Dock the assistant in the drawer"
        @click="dockAssistant"
      >
        <Sparkles class="h-3.5 w-3.5" /> Assistant
      </button>
      <span class="ml-auto flex items-center gap-0.5">
        <button
          type="button"
          class="grid h-6 w-6 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary disabled:opacity-40"
          title="Refresh"
          :disabled="databaseStore.isLoadingData || databaseStore.isLoadingTables"
          @click="databaseStore.refresh()"
        >
          <RefreshCw
            class="h-3.5 w-3.5"
            :class="{
              'animate-spin': databaseStore.isLoadingData || databaseStore.isLoadingTables
            }"
          />
        </button>
        <span class="mx-1 h-3.5 w-px theme-border-bg" />
        <button
          data-test="collapse"
          type="button"
          class="grid h-6 w-6 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          :title="databaseStore.view === 'collapsed' ? 'Show' : 'Collapse'"
          @click="databaseStore.toggleCollapsed()"
        >
          <ChevronDown
            class="h-3.5 w-3.5 transition-transform"
            :class="{ '-rotate-180': databaseStore.view === 'collapsed' }"
          />
        </button>
        <button
          data-test="expand"
          type="button"
          class="grid h-6 w-6 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          :title="databaseStore.view === 'expanded' ? 'Restore' : 'Expand'"
          @click="databaseStore.toggleExpanded()"
        >
          <Minimize2 v-if="databaseStore.view === 'expanded'" class="h-3.5 w-3.5" />
          <Maximize2 v-else class="h-3.5 w-3.5" />
        </button>
        <button
          data-test="close"
          type="button"
          class="grid h-6 w-6 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          title="Close"
          @click="handleClose"
        >
          <X class="h-3.5 w-3.5" />
        </button>
      </span>
    </div>
    <NoticeBar scope="database" />

    <div
      v-if="databaseStore.view !== 'collapsed'"
      ref="bodyRef"
      data-test="database-body"
      class="flex min-h-0 flex-1"
    >
      <TablesColumn
        ref="tablesColumn"
        class="flex-none border-r theme-border"
        :style="{ width: databaseStore.columnWidth + 'px' }"
      />
      <div
        class="w-1 flex-none cursor-col-resize transition-colors hover:bg-[var(--accent-color)]/50"
        :class="{ 'bg-[var(--accent-color)]/50': isResizing }"
        @mousedown="startResize"
      />
      <div class="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TabsRow />
        <template v-if="databaseStore.activeTab?.kind === 'table'">
          <DatabaseToolbar />
          <DatabaseGrid class="flex-1" />
          <GridFooter />
        </template>
        <SqlTab v-else-if="databaseStore.activeTab?.kind === 'sql'" />
        <ActivityTab v-else-if="databaseStore.activeTab?.kind === 'activity'" />
        <div v-else class="flex flex-1 flex-col items-center justify-center gap-1 theme-text-muted">
          <p class="text-sm">Pick a table on the left</p>
          <p class="text-xs opacity-70">or open a SQL tab with +</p>
        </div>
      </div>
      <template v-if="databaseStore.assistantDock === 'drawer' && aiStore.showPanel">
        <div
          class="w-1 flex-none cursor-col-resize transition-colors hover:bg-[var(--accent-color)]/50"
          :class="{ 'bg-[var(--accent-color)]/50': resizingAssistant }"
          @mousedown="startAssistantResize"
        />
        <div
          data-test="docked-assistant"
          class="flex-none overflow-hidden"
          :style="{ width: databaseStore.assistantWidth + 'px' }"
        >
          <AssistantPanel :show="true" docked @close="aiStore.closePanel()" />
        </div>
      </template>
    </div>
    <RowInspectorModal />
  </div>
</template>
