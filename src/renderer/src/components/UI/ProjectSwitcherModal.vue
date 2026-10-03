<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { Search, FolderCode, Plus } from 'lucide-vue-next'
import { useProjectStore, type Project } from '../../stores/projectStore'
import { useFileStore } from '../../stores/fileStore'

const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const projectStore = useProjectStore()
const fileStore = useFileStore()

const searchQuery = ref('')
const selectedIndex = ref(0)
const inputRef = ref<HTMLInputElement | null>(null)

const filteredProjects = computed<Project[]>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return projectStore.projects
  return projectStore.projects.filter(
    (p) => p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q)
  )
})

// The "Add Laravel Project" row sits at index === filteredProjects.length
const addProjectIndex = computed(() => filteredProjects.value.length)
const totalRows = computed(() => filteredProjects.value.length + 1)

function defaultSelectedIndex(): number {
  const list = filteredProjects.value
  if (list.length === 0) return 0 // the "Add" row
  const firstNonActive = list.findIndex((p) => p.id !== projectStore.activeProjectId)
  return firstNonActive === -1 ? 0 : firstNonActive
}

watch(
  () => props.show,
  async (isOpen) => {
    if (isOpen) {
      searchQuery.value = ''
      selectedIndex.value = defaultSelectedIndex()
      await nextTick()
      inputRef.value?.focus()
    }
  }
)

watch(filteredProjects, () => {
  selectedIndex.value = Math.min(selectedIndex.value, totalRows.value - 1)
})

async function switchToProject(project: Project) {
  if (project.id !== projectStore.activeProjectId) {
    emit('close')
    if (!(await fileStore.confirmDiscardChanges('switch project'))) return
    fileStore.reset()
    projectStore.setActiveProject(project)
    return
  }
  emit('close')
}

async function addProject() {
  emit('close')
  await projectStore.selectProject()
}

function activateSelection() {
  if (selectedIndex.value === addProjectIndex.value) {
    addProject()
    return
  }
  const project = filteredProjects.value[selectedIndex.value]
  if (project) {
    switchToProject(project)
  }
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    selectedIndex.value = Math.min(selectedIndex.value + 1, totalRows.value - 1)
    scrollToSelected()
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    selectedIndex.value = Math.max(selectedIndex.value - 1, 0)
    scrollToSelected()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    activateSelection()
  } else if (e.key === 'Escape') {
    emit('close')
  }
}

function scrollToSelected() {
  nextTick(() => {
    const selected = document.querySelector('.project-result.selected')
    selected?.scrollIntoView({ block: 'nearest' })
  })
}

function handleBackdropClick(e: MouseEvent) {
  if (e.target === e.currentTarget) {
    emit('close')
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show"
        class="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] p-4 bg-black/70 backdrop-blur-sm"
        @click="handleBackdropClick"
      >
        <div
          class="theme-bg-secondary border theme-border rounded-lg shadow-2xl w-full max-w-xl overflow-hidden"
        >
          <!-- Search Input -->
          <div class="flex items-center gap-3 px-4 py-3 border-b theme-border">
            <Search class="w-4 h-4 theme-text-muted flex-shrink-0" />
            <input
              ref="inputRef"
              v-model="searchQuery"
              type="text"
              placeholder="Switch project..."
              class="flex-1 bg-transparent border-none outline-none text-sm theme-text-primary placeholder:theme-text-muted"
              @keydown="handleKeydown"
            />
          </div>

          <!-- Results -->
          <div class="max-h-[50vh] overflow-auto">
            <div
              v-if="projectStore.projects.length > 0 && filteredProjects.length === 0"
              class="px-4 py-6 text-center theme-text-muted text-sm"
            >
              No projects match "{{ searchQuery }}"
            </div>

            <div
              v-for="(project, index) in filteredProjects"
              :key="project.id"
              class="project-result flex items-center gap-3 px-4 py-2 cursor-pointer transition-colors"
              :class="{
                'selected theme-bg-active': index === selectedIndex,
                'hover:theme-bg-hover': index !== selectedIndex
              }"
              @click="switchToProject(project)"
              @mouseenter="selectedIndex = index"
            >
              <FolderCode class="w-4 h-4 flex-shrink-0 theme-text-muted" />
              <div class="flex-1 min-w-0">
                <div class="text-sm font-medium theme-text-primary truncate">
                  {{ project.name }}
                </div>
                <div class="text-xs theme-text-muted truncate">{{ project.path }}</div>
              </div>
              <span
                v-if="project.id === projectStore.activeProjectId"
                class="flex-shrink-0 text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-yellow-400/20 text-yellow-400"
              >
                Current
              </span>
            </div>

            <!-- Add Laravel Project row -->
            <div
              class="project-result flex items-center gap-3 px-4 py-2 cursor-pointer transition-colors border-t theme-border"
              :class="{
                'selected theme-bg-active': selectedIndex === addProjectIndex,
                'hover:theme-bg-hover': selectedIndex !== addProjectIndex
              }"
              @click="addProject"
              @mouseenter="selectedIndex = addProjectIndex"
            >
              <Plus class="w-4 h-4 flex-shrink-0 theme-text-muted" />
              <div class="flex-1 min-w-0">
                <div class="text-sm font-medium theme-text-primary">Add Laravel Project…</div>
                <div class="text-xs theme-text-muted">Open a directory picker</div>
              </div>
            </div>
          </div>

          <!-- Footer hint -->
          <div class="px-4 py-2 border-t theme-border theme-bg-primary">
            <div class="flex items-center gap-4 text-xs theme-text-muted">
              <span><kbd class="px-1.5 py-0.5 rounded theme-bg-tertiary">↑↓</kbd> navigate</span>
              <span><kbd class="px-1.5 py-0.5 rounded theme-bg-tertiary">↵</kbd> switch</span>
              <span><kbd class="px-1.5 py-0.5 rounded theme-bg-tertiary">esc</kbd> close</span>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.15s ease;
}

.modal-enter-active > div,
.modal-leave-active > div {
  transition: transform 0.15s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from > div,
.modal-leave-to > div {
  transform: translateY(-10px);
}
</style>
