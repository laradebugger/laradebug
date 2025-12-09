<script setup lang="ts">
import { ref, nextTick, watch } from 'vue'

const props = defineProps<{
  output: string
  isExecuting?: boolean
  error?: string
}>()

const outputRef = ref<HTMLDivElement | null>(null)

// Auto-scroll to bottom when output changes
watch(() => props.output, async () => {
  await nextTick()
  if (outputRef.value) {
    outputRef.value.scrollTop = outputRef.value.scrollHeight
  }
})

function copyOutput() {
  navigator.clipboard.writeText(props.output)
}

function clearOutput() {
  // This will be handled by parent
}
</script>

<template>
  <div class="output-panel">
    <div class="output-header">
      <span class="output-title">Output</span>
      <div class="output-actions">
        <span v-if="isExecuting" class="executing">
          <span class="spinner"></span>
          Executing...
        </span>
        <button
          class="btn-icon"
          @click="copyOutput"
          :disabled="!output"
          title="Copy output"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M4 2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V2zm2-1a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H6zM2 5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1h1v1a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1v1H2z"/>
          </svg>
        </button>
      </div>
    </div>
    <div ref="outputRef" class="output-content">
      <pre v-if="output" :class="{ 'has-error': error }">{{ output }}</pre>
      <div v-else class="output-placeholder">
        <span>Press <kbd>Cmd</kbd> + <kbd>Enter</kbd> to execute</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.output-panel {
  display: flex;
  flex-direction: column;
  background: var(--bg-secondary);
  border-top: 1px solid var(--border-color);
  min-height: 150px;
  max-height: 50%;
}

.output-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-color);
  background: var(--bg-tertiary);
}

.output-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-muted);
}

.output-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.executing {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--accent-color);
}

.spinner {
  width: 12px;
  height: 12px;
  border: 2px solid var(--border-color);
  border-top-color: var(--accent-color);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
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

.btn-icon:hover:not(:disabled) {
  background: var(--bg-secondary);
  color: var(--text-primary);
}

.btn-icon:disabled {
  opacity: 0.3;
}

.output-content {
  flex: 1;
  overflow: auto;
  padding: 12px;
}

.output-content pre {
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0;
  color: var(--success-color);
}

.output-content pre.has-error {
  color: var(--error-color);
}

.output-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--text-muted);
  font-size: 13px;
}

.output-placeholder kbd {
  display: inline-block;
  padding: 2px 6px;
  margin: 0 2px;
  font-family: var(--font-mono);
  font-size: 11px;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: 4px;
}
</style>
