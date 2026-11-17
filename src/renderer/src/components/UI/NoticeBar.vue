<script setup lang="ts">
import { watch, onBeforeUnmount } from 'vue'
import { useNoticeStore, type NoticeScope } from '../../stores/noticeStore'
import NoticeBody from './NoticeBody.vue'

// Sits directly under a panel header and shows that panel's notice. A bar
// whose panel is mounted but not visible (collapsed sidebar) sets `active`
// false and the notice goes to the top-centre line instead.
const props = withDefaults(defineProps<{ scope: NoticeScope; active?: boolean }>(), {
  active: true
})
const store = useNoticeStore()
const notice = store.forScope(props.scope)
let release: (() => void) | null = null

watch(
  () => props.active,
  (active) => {
    if (active && !release) {
      release = store.claimScope(props.scope)
    } else if (!active && release) {
      release()
      release = null
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  release?.()
  release = null
})
</script>

<template>
  <div
    v-if="notice"
    class="flex h-7 flex-none items-center border-b theme-border theme-bg-secondary"
  >
    <NoticeBody :notice="notice" />
  </div>
</template>
