<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  text: string
  query?: string
}>()

type Segment = { text: string; match: boolean }

const segments = computed<Segment[]>(() => {
  const text = props.text ?? ''
  const q = (props.query ?? '').trim()
  if (!q) return [{ text, match: false }]
  const lowerText = text.toLowerCase()
  const lowerQ = q.toLowerCase()
  const out: Segment[] = []
  let i = 0
  while (i <= text.length) {
    const found = lowerText.indexOf(lowerQ, i)
    if (found === -1) {
      if (i < text.length) out.push({ text: text.slice(i), match: false })
      break
    }
    if (found > i) out.push({ text: text.slice(i, found), match: false })
    out.push({ text: text.slice(found, found + lowerQ.length), match: true })
    i = found + lowerQ.length
  }
  return out
})
</script>

<template>
  <span
    ><template v-for="(seg, idx) in segments" :key="idx"
      ><mark v-if="seg.match" class="match-hl">{{ seg.text }}</mark
      ><template v-else>{{ seg.text }}</template></template
    ></span
  >
</template>

<style scoped>
.match-hl {
  background: color-mix(in srgb, var(--accent-color) 35%, transparent);
  color: inherit;
  padding: 0 1px;
  border-radius: 2px;
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent-color) 50%, transparent);
}
</style>
