<script setup lang="ts">
import { onMounted } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { FolderCode, Plus, X } from 'lucide-vue-next'

const projectStore = useProjectStore()

onMounted(() => {
  projectStore.loadProjects()
})
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden">
    <!-- Section Header -->
    <div class="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
      <span class="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Projects</span>
      <button
        class="w-6 h-6 flex items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
        @click="projectStore.selectProject()"
        title="Add project"
      >
        <Plus class="w-4 h-4" />
      </button>
    </div>

    <!-- Loading State -->
    <div v-if="projectStore.isLoading" class="p-6 text-center text-zinc-500">
      Loading...
    </div>

    <!-- Empty State -->
    <div v-else-if="projectStore.projects.length === 0" class="p-6 text-center text-zinc-500">
      <p class="mb-3">No projects yet</p>
      <button
        class="px-3 py-1.5 text-xs rounded bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-zinc-100 transition-colors"
        @click="projectStore.selectProject()"
      >
        Add Project
      </button>
    </div>

    <!-- Project List -->
    <ul v-else class="flex-1 overflow-y-auto p-2 space-y-0.5">
      <li
        v-for="project in projectStore.projects"
        :key="project.id"
        class="group flex items-center gap-2.5 px-3 py-2.5 rounded-md cursor-pointer transition-colors"
        :class="projectStore.activeProject?.id === project.id
          ? 'bg-amber-400 text-zinc-900'
          : 'hover:bg-zinc-800'"
        @click="projectStore.setActiveProject(project)"
      >
        <!-- Folder Icon -->
        <FolderCode
          class="w-4 h-4 flex-shrink-0"
          :class="projectStore.activeProject?.id === project.id ? 'text-zinc-900' : 'text-zinc-500'"
        />

        <!-- Project Info -->
        <div class="flex-1 min-w-0 flex flex-col gap-0.5">
          <span
            class="font-medium text-[13px] truncate"
            :class="projectStore.activeProject?.id === project.id ? 'text-zinc-900' : 'text-zinc-200'"
          >
            {{ project.name }}
          </span>
          <span
            class="text-[11px] truncate"
            :class="projectStore.activeProject?.id === project.id ? 'text-zinc-700' : 'text-zinc-500'"
          >
            {{ project.path }}
          </span>
        </div>

        <!-- Remove Button -->
        <button
          class="flex-shrink-0 w-5 h-5 flex items-center justify-center rounded opacity-0 group-hover:opacity-100 transition-opacity"
          :class="projectStore.activeProject?.id === project.id
            ? 'text-zinc-700 hover:bg-zinc-900/20 hover:text-zinc-900'
            : 'text-zinc-500 hover:bg-zinc-700 hover:text-zinc-200'"
          @click.stop="projectStore.removeProject(project.id)"
          title="Remove project"
        >
          <X class="w-3 h-3" />
        </button>
      </li>
    </ul>
  </div>
</template>
