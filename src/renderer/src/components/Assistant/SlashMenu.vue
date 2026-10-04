<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { SlashAction } from '../../assistant/actions'

// The menu under a leading `/`: filtered as the user types, ↑↓ move, Enter picks
const props = defineProps<{ query: string; actions: SlashAction[] }>()
const emit = defineEmits<{ pick: [action: SlashAction] }>()

const filtered = computed(() =>
  props.actions.filter((a) => a.id.startsWith(props.query.toLowerCase()))
)
const active = ref(0)
watch(
  () => props.query,
  () => (active.value = 0)
)

function move(delta: 1 | -1) {
  const n = filtered.value.length
  if (!n) return
  active.value = (active.value + delta + n) % n
}
function pickActive() {
  const a = filtered.value[active.value]
  if (a) emit('pick', a)
}
defineExpose({ move, pickActive })
</script>

<template>
  <div
    role="listbox"
    aria-label="Actions"
    class="rounded-lg border theme-border theme-bg-secondary p-1 text-xs shadow-lg"
  >
    <div v-if="filtered.length === 0" class="px-2 py-1 theme-text-muted">No action matches</div>
    <button
      v-for="(a, i) in filtered"
      :key="a.id"
      :data-test="`slash-${a.id}`"
      type="button"
      role="option"
      :aria-selected="i === active"
      class="flex w-full items-baseline gap-2 rounded px-2 py-1 text-left"
      :class="i === active ? 'theme-bg-hover theme-text-primary' : 'theme-text-secondary'"
      @mouseenter="active = i"
      @click="emit('pick', a)"
    >
      <span class="w-16 flex-none font-mono">{{ a.label }}</span>
      <span class="min-w-0 truncate theme-text-muted">{{ a.description }}</span>
    </button>
  </div>
</template>
