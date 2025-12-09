<script setup lang="ts">
import { onMounted } from 'vue'
import { useProjectStore } from '../../stores/projectStore'

const projectStore = useProjectStore()

onMounted(() => {
  projectStore.loadProjects()
})
</script>

<template>
  <div class="project-list">
    <div class="section-header">
      <span class="section-title">Projects</span>
      <button
        class="btn-icon"
        @click="projectStore.selectProject()"
        title="Add project"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
          <path d="M14 7H9V2H7v5H2v2h5v5h2V9h5z"/>
        </svg>
      </button>
    </div>

    <div v-if="projectStore.isLoading" class="loading">
      Loading...
    </div>

    <div v-else-if="projectStore.projects.length === 0" class="empty">
      <p>No projects yet</p>
      <button class="btn btn-secondary btn-sm" @click="projectStore.selectProject()">
        Add Project
      </button>
    </div>

    <ul v-else class="projects">
      <li
        v-for="project in projectStore.projects"
        :key="project.id"
        :class="['project-item', { active: projectStore.activeProject?.id === project.id }]"
        @click="projectStore.setActiveProject(project)"
      >
        <div class="project-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M1.5 2A1.5 1.5 0 0 0 0 3.5v9A1.5 1.5 0 0 0 1.5 14h13a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 14.5 4H7.414l-1-1H1.5zM1 3.5a.5.5 0 0 1 .5-.5h4.586l1 1H14.5a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-13a.5.5 0 0 1-.5-.5v-9z"/>
          </svg>
        </div>
        <div class="project-info">
          <span class="project-name truncate">{{ project.name }}</span>
          <span class="project-meta truncate">{{ project.path }}</span>
        </div>
        <button
          class="btn-icon remove-btn"
          @click.stop="projectStore.removeProject(project.id)"
          title="Remove project"
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
            <path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/>
          </svg>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.project-list {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-color);
}

.section-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-muted);
}

.btn-icon {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  color: var(--text-secondary);
  transition: all 0.15s ease;
}

.btn-icon:hover {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.loading, .empty {
  padding: 24px 16px;
  text-align: center;
  color: var(--text-muted);
}

.empty p {
  margin-bottom: 12px;
}

.btn-sm {
  padding: 6px 12px;
  font-size: 12px;
}

.projects {
  list-style: none;
  flex: 1;
  overflow-y: auto;
  padding: 8px;
}

.project-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.project-item:hover {
  background: var(--bg-tertiary);
}

.project-item.active {
  background: var(--accent-color);
}

.project-icon {
  flex-shrink: 0;
  color: var(--text-secondary);
}

.project-item.active .project-icon {
  color: white;
}

.project-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.project-name {
  font-weight: 500;
  font-size: 13px;
}

.project-item.active .project-name {
  color: white;
}

.project-meta {
  font-size: 11px;
  color: var(--text-muted);
}

.project-item.active .project-meta {
  color: rgba(255, 255, 255, 0.7);
}

.remove-btn {
  opacity: 0;
  flex-shrink: 0;
}

.project-item:hover .remove-btn {
  opacity: 1;
}

.project-item.active .remove-btn {
  color: rgba(255, 255, 255, 0.8);
}

.project-item.active .remove-btn:hover {
  background: rgba(255, 255, 255, 0.2);
  color: white;
}
</style>
