<script setup lang="ts">
import { onMounted } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { Plus, X } from 'lucide-vue-next'

const projectStore = useProjectStore()

onMounted(() => {
  projectStore.loadProjects()
})
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden">
    <!-- Section Header -->
    <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
      <span class="text-[11px] font-semibold uppercase tracking-wide theme-text-muted"
        >Projects</span
      >
      <button
        class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
        @click="projectStore.selectProject()"
        title="Add project"
      >
        <Plus class="w-4 h-4" />
      </button>
    </div>

    <!-- Loading State -->
    <div v-if="projectStore.isLoading" class="p-6 text-center theme-text-muted">Loading...</div>

    <!-- Empty State -->
    <div v-else-if="projectStore.projects.length === 0" class="p-6 text-center theme-text-muted">
      <p class="mb-3">No projects yet</p>
      <button
        class="px-3 py-1.5 text-xs rounded theme-bg-tertiary theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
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
        class="group flex items-center gap-2.5 px-3 py-2.5 rounded-md cursor-pointer transition-all duration-150"
        :class="
          projectStore.activeProject?.id === project.id
            ? 'theme-accent-bg'
            : 'hover:theme-bg-active'
        "
        :style="
          projectStore.activeProject?.id === project.id ? { color: 'var(--accent-text)' } : {}
        "
        @click="projectStore.setActiveProject(project)"
      >
        <!-- Laravel Icon -->
        <img
          :src="'./icons/files/artisan.svg'"
          alt=""
          class="w-4 h-4 flex-shrink-0"
          :style="
            projectStore.activeProject?.id === project.id
              ? { filter: 'brightness(0) invert(1)', opacity: 0.9 }
              : {}
          "
        />

        <!-- Project Info -->
        <div class="flex-1 min-w-0 flex flex-col gap-0.5">
          <span
            class="font-medium text-[13px] truncate"
            :style="
              projectStore.activeProject?.id === project.id
                ? { color: 'var(--accent-text)' }
                : { color: 'var(--text-primary)' }
            "
          >
            {{ project.name }}
          </span>
          <span
            class="text-[11px] truncate"
            :style="
              projectStore.activeProject?.id === project.id
                ? { color: 'var(--accent-text)', opacity: 0.7 }
                : { color: 'var(--text-muted)' }
            "
          >
            {{ project.path }}
          </span>
        </div>

        <!-- Remove Button -->
        <button
          class="flex-shrink-0 w-5 h-5 flex items-center justify-center rounded opacity-0 group-hover:opacity-100 transition-opacity"
          :style="
            projectStore.activeProject?.id === project.id
              ? { color: 'var(--accent-text)', opacity: 0.7 }
              : { color: 'var(--text-muted)' }
          "
          @click.stop="projectStore.removeProject(project.id)"
          title="Remove project"
        >
          <X class="w-3 h-3" />
        </button>
      </li>
    </ul>
  </div>
</template>
