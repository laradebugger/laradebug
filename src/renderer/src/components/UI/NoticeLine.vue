<script setup lang="ts">
import { useNoticeStore } from '../../stores/noticeStore'
import NoticeBody from './NoticeBody.vue'

// Top-centre line for notices whose panel is not on screen (or that have none)
const store = useNoticeStore()
</script>

<template>
  <Teleport to="#overlays">
    <div
      class="pointer-events-none fixed left-1/2 top-11 z-[90] flex w-[560px] max-w-[90vw] -translate-x-1/2 flex-col gap-1.5"
    >
      <TransitionGroup name="notice-line">
        <div
          v-for="n in store.forLine"
          :key="n.id"
          class="pointer-events-auto flex h-8 items-center overflow-hidden rounded-md border theme-border theme-bg-secondary shadow-lg"
        >
          <NoticeBody :notice="n" />
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.notice-line-enter-active,
.notice-line-leave-active {
  transition:
    opacity 120ms ease,
    transform 120ms ease;
}
.notice-line-enter-from,
.notice-line-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
