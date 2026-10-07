<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import { Check } from 'lucide-vue-next'
import BaseModal from '../UI/BaseModal.vue'
import LogoMark from '../UI/LogoMark.vue'
import SafetyStep from './steps/SafetyStep.vue'
import ThemeStep from './steps/ThemeStep.vue'
import AssistantStep from './steps/AssistantStep.vue'
import EditorStep from './steps/EditorStep.vue'
import { useSettingsStore } from '../../stores/settingsStore'

// First launch: four steps over the welcome page. Only Finish and Skip setup close it (no ✕, the
// backdrop and ⎋ do nothing); every choice saves as it is made, so skipping part-way keeps it.
const props = defineProps<{ show: boolean }>()
const emit = defineEmits<{ complete: [] }>()

type StepDef = { name: string; component: Component }
const STEPS: StepDef[] = [
  { name: 'Before you run', component: SafetyStep },
  { name: 'Theme', component: ThemeStep },
  { name: 'Assistant', component: AssistantStep },
  { name: 'Editor', component: EditorStep }
]
const settings = useSettingsStore()
const index = ref(0)
const last = computed(() => index.value === STEPS.length - 1)

function stateOf(i: number): 'current' | 'done' | 'ahead' {
  return i === index.value ? 'current' : i < index.value ? 'done' : 'ahead'
}
// A step's text fields save on blur; ⌘↵ and ⎋ unmount the step without one, so blur it first
function commitField(): void {
  const el = document.activeElement
  if (el instanceof HTMLInputElement) el.blur()
}
function goTo(i: number): void {
  commitField()
  if (i < index.value) index.value = i
}
async function done(): Promise<void> {
  commitField()
  await settings.updateSettings({ onboardingComplete: true })
  emit('complete')
}
function next(): void {
  commitField()
  if (last.value) void done()
  else index.value++
}
</script>

<template>
  <BaseModal
    :open="props.show"
    title="Set up Laradebug"
    size="setup"
    initial-focus="[data-test='wizard-next']"
    :closable="false"
    @confirm="next"
  >
    <template #header>
      <span data-test="wizard-count" class="font-mono text-[11px] theme-text-muted"
        >{{ index + 1 }} of {{ STEPS.length }}</span
      >
    </template>
    <div class="flex items-center border-b theme-border px-5 py-3.5 text-xs">
      <span data-test="wizard-mark" class="mr-3 flex"><LogoMark :size="14" /></span>
      <template v-for="(s, i) in STEPS" :key="s.name">
        <button
          data-test="step-pill"
          :data-state="stateOf(i)"
          type="button"
          class="inline-flex items-center gap-1.5"
          :class="{
            'theme-text-primary': stateOf(i) === 'current',
            'theme-text-secondary': stateOf(i) === 'done',
            'theme-text-muted cursor-default': stateOf(i) === 'ahead'
          }"
          :aria-current="stateOf(i) === 'current' ? 'step' : undefined"
          :disabled="stateOf(i) === 'ahead'"
          @click="goTo(i)"
        >
          <span
            class="grid h-[18px] w-[18px] place-items-center rounded-full font-mono text-[10px]"
            :class="{
              'theme-accent-bg theme-accent-text step-ring': stateOf(i) === 'current',
              'border theme-ok-line theme-ok-soft theme-ok': stateOf(i) === 'done',
              'border theme-border': stateOf(i) === 'ahead'
            }"
          >
            <Check v-if="stateOf(i) === 'done'" class="h-3 w-3" />
            <template v-else>{{ i + 1 }}</template>
          </span>
          {{ s.name }}
        </button>
        <span
          v-if="i < STEPS.length - 1"
          class="mx-2.5 h-0.5 flex-1 rounded-sm"
          :class="i < index ? 'theme-ok-bg' : 'theme-border-bg'"
        ></span>
      </template>
    </div>
    <div class="min-h-[300px] px-6 pb-5 pt-5">
      <component :is="STEPS[index].component" />
    </div>
    <template #footer>
      <button
        data-test="wizard-skip"
        type="button"
        class="mr-auto h-7 rounded-[5px] px-3 text-xs theme-text-secondary hover:theme-text-primary"
        @click="done"
      >
        Skip setup
      </button>
      <button
        v-if="index > 0"
        data-test="wizard-back"
        type="button"
        class="h-7 rounded-[5px] border theme-edge px-3 text-xs theme-text-primary hover:theme-bg-hover"
        @click="index--"
      >
        Back
      </button>
      <button
        data-test="wizard-next"
        type="button"
        class="inline-flex h-7 items-center gap-1.5 rounded-[5px] px-3 text-xs font-semibold theme-accent-bg theme-accent-text"
        @click="next"
      >
        {{ last ? 'Finish' : 'Continue' }}
        <span class="font-mono text-[10px] font-normal opacity-70">⌘↵</span>
      </button>
    </template>
  </BaseModal>
</template>

<style scoped>
.step-ring {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent-color) 25%, transparent);
}
</style>
