<script setup lang="ts">
import { computed } from 'vue'
import type { AIMessage } from '@shared/types'
import { chipId, chipLabel } from '../../assistant/context'

// What the user sent: the attachments as small chips (images as thumbnails), then the question
const props = defineProps<{ message: AIMessage }>()
const images = computed(() =>
  (props.message.attachments ?? []).filter(
    (a): a is Extract<typeof a, { kind: 'image' }> => a.kind === 'image'
  )
)
const others = computed(() => (props.message.attachments ?? []).filter((a) => a.kind !== 'image'))
</script>

<template>
  <div data-test="user-message" class="rounded-lg p-3 text-[13px] theme-bg-tertiary">
    <div v-if="others.length" class="mb-1.5 flex flex-wrap gap-1">
      <span
        v-for="a in others"
        :key="chipId(a)"
        class="inline-flex h-[18px] items-center rounded-full border theme-border px-2 text-[10px] theme-text-secondary"
        >{{ chipLabel(a) }}</span
      >
    </div>
    <div v-if="images.length" class="mb-1.5 flex flex-wrap gap-1.5">
      <template v-for="img in images" :key="chipId(img)">
        <img
          v-if="img.data"
          data-test="message-image"
          :src="`data:${img.mediaType};base64,${img.data}`"
          :alt="img.name"
          :title="img.name"
          class="h-16 max-w-[160px] rounded border theme-border object-cover"
        />
        <!-- a kept thread does not keep image bytes -->
        <span
          v-else
          class="inline-flex h-[18px] items-center rounded-full border theme-border px-2 text-[10px] theme-text-muted"
          >{{ img.name }} · image not kept</span
        >
      </template>
    </div>
    <p class="m-0 whitespace-pre-wrap break-words theme-text-primary">{{ message.content }}</p>
  </div>
</template>
