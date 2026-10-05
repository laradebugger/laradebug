<script setup lang="ts">
import type { AIMessage } from '@shared/types'
import { chipId, chipLabel } from '../../assistant/context'

// What the user sent: the attachments as small chips, then the question
defineProps<{ message: AIMessage }>()
</script>

<template>
  <div data-test="user-message" class="rounded-lg p-3 text-[13px] theme-bg-tertiary">
    <div v-if="message.attachments?.length" class="mb-1.5 flex flex-wrap gap-1">
      <span
        v-for="a in message.attachments"
        :key="chipId(a)"
        class="inline-flex h-[18px] items-center rounded-full border theme-border px-2 text-[10px] theme-text-secondary"
        >{{ chipLabel(a) }}</span
      >
    </div>
    <p class="m-0 whitespace-pre-wrap break-words theme-text-primary">{{ message.content }}</p>
  </div>
</template>
