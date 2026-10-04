<script setup lang="ts">
import { onMounted, onBeforeUnmount } from 'vue'
import { useNoticeStore, type NoticeScope } from '../../stores/noticeStore'
import NoticeBody from './NoticeBody.vue'

// Sits directly under a panel header and shows that panel's notice
const props = defineProps<{ scope: NoticeScope }>()
const store = useNoticeStore()
const notice = store.forScope(props.scope)
let release: (() => void) | null = null

onMounted(() => {
  release = store.claimScope(props.scope)
})
onBeforeUnmount(() => release?.())
</script>

<template>
  <div v-if="notice" class="flex h-7 flex-none items-center border-b theme-border theme-bg-secondary">
    <NoticeBody :notice="notice" />
  </div>
</template>
