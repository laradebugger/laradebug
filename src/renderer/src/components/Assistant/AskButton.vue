<script setup lang="ts">
import type { AIAttachment } from '@shared/types'
import { useAIStore } from '../../stores/aiStore'

// Ask on a ledger row, a query row or a request row: the assistant opens with that item
// attached, the composer focused — no copy-paste. Visible while its `.group` row is hovered.
const props = defineProps<{ attachment: () => AIAttachment }>()
const aiStore = useAIStore()

function ask(): void {
  aiStore.attachFocus(props.attachment())
  aiStore.openPanel()
  aiStore.requestFocus()
}
</script>

<template>
  <button
    data-test="ask"
    type="button"
    data-btn-exempt="the accent-tinted Ask chip, drawn by its scoped CSS"
    class="focus-ring ask-button inline-flex h-5 flex-none items-center rounded px-1.5 font-sans text-[10px] font-medium theme-accent opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
    aria-label="Ask the assistant about this"
    title="Ask the assistant about this"
    @click.stop="ask"
  >
    Ask
  </button>
</template>

<style>
.ask-button {
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
}
.ask-button:hover {
  filter: brightness(1.25);
}
</style>
