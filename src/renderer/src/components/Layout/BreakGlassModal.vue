<script setup lang="ts">
import { ref } from 'vue'
import { ShieldAlert } from 'lucide-vue-next'
import BaseModal from '../UI/BaseModal.vue'
import { useBreakGlassStore } from '../../stores/breakGlassStore'
import { notify } from '../../stores/noticeStore'

// One deliberate step: the project's name typed out, and a time that ends on its own
const props = defineProps<{ open: boolean; projectPath: string; projectName: string }>()
const emit = defineEmits<{ close: [] }>()

const store = useBreakGlassStore()
const minutes = ref(30)
const typed = ref('')
const busy = ref(false)

async function confirm(): Promise<void> {
  if (typed.value !== props.projectName || busy.value) return
  busy.value = true
  try {
    await store.start(props.projectPath, minutes.value, typed.value)
    emit('close')
  } catch (e) {
    notify({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <BaseModal
    :open="open"
    title="Break glass"
    size="sm"
    initial-focus="[data-test='bg-name']"
    @close="emit('close')"
    @confirm="confirm"
  >
    <div class="p-4 text-xs">
      <p class="m-0 flex items-center gap-2 text-sm font-semibold text-error">
        <ShieldAlert class="h-4 w-4 flex-none" /> Break glass on {{ projectName }}
      </p>
      <ul class="mb-3 mt-2 list-disc space-y-0.5 pl-5 theme-text-secondary">
        <li>Data changes and DDL on production, one card each</li>
        <li>Migrate and Roll back on production</li>
        <li>Logged for the postmortem</li>
      </ul>
      <div class="mb-3 flex items-center gap-3" role="radiogroup" aria-label="How long">
        <span class="theme-text-muted">For</span>
        <label
          v-for="m in [15, 30, 60]"
          :key="m"
          class="flex items-center gap-1 theme-text-primary"
        >
          <input
            v-model="minutes"
            :data-test="`bg-minutes-${m}`"
            type="radio"
            name="bg-minutes"
            :value="m"
          />
          {{ m }} min
        </label>
      </div>
      <label class="block theme-text-muted">
        Type <span class="font-mono theme-text-primary">{{ projectName }}</span> to confirm
        <input
          v-model="typed"
          data-test="bg-name"
          type="text"
          autocomplete="off"
          spellcheck="false"
          class="mt-1 block h-7 w-full rounded border theme-edge px-2 font-mono text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus"
        />
      </label>
    </div>
    <template #footer>
      <button
        type="button"
        class="rounded px-3 py-1 text-xs theme-bg-tertiary theme-text-secondary hover:theme-bg-hover"
        @click="emit('close')"
      >
        Cancel
      </button>
      <button
        data-test="bg-confirm"
        type="button"
        :disabled="typed !== projectName || busy"
        class="rounded border theme-err-line theme-err hover:theme-err-soft px-3 py-1 text-xs font-semibold disabled:opacity-40"
        @click="confirm"
      >
        Break glass
      </button>
    </template>
  </BaseModal>
</template>
