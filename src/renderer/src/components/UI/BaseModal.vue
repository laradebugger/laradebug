<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { X } from 'lucide-vue-next'
import { useOverlays, OVERLAY_Z_BASE } from '../../composables/useOverlays'

/**
 * The one dialog shell: thin uppercase header on the darker surface, body,
 * optional footer on the same surface. Registers with the overlay registry,
 * which handles Escape, focus and `inert` on the app behind it. With
 * `anchorEl` it is a menu under that element instead of a centred dialog —
 * same registry, no dim.
 */
const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'prefs' | 'menu' | 'update' | 'setup'
    closable?: boolean
    initialFocus?: string
    anchor?: 'center' | 'top'
    anchorEl?: HTMLElement | null
    labelledBy?: string
    interceptEscape?: () => boolean
  }>(),
  { size: 'md', closable: true, anchor: 'center' }
)

const emit = defineEmits<{ close: []; confirm: []; keydown: [event: KeyboardEvent] }>()

const id = `modal-${Math.random().toString(36).slice(2, 10)}`
const titleId = `${id}-title`
const dialogRef = ref<HTMLElement | null>(null)
const overlays = useOverlays()
let unregister: (() => void) | null = null

const widths = {
  xs: '280px',
  sm: '420px',
  md: '640px',
  lg: '900px',
  xl: '1180px',
  prefs: '900px',
  menu: '600px',
  update: '900px',
  setup: '720px'
}
const index = computed(() => overlays.indexOf(id))
const zIndex = computed(() => OVERLAY_Z_BASE + Math.max(index.value, 0) * 10)
const anchored = computed(() => !!props.anchorEl)
const backdropOpacity = computed(() => (anchored.value ? 0 : index.value <= 0 ? 0.6 : 0.2))

// Under the anchor, left edges aligned, kept 8 px inside the window; measured again on resize
const anchorPos = ref<{ left: number; top: number } | null>(null)
function measure(): void {
  if (!props.anchorEl) return
  const r = props.anchorEl.getBoundingClientRect()
  const width = parseInt(widths[props.size], 10)
  const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
  anchorPos.value = { left, top: r.bottom + 6 }
}
const dialogStyle = computed(() =>
  anchored.value && anchorPos.value
    ? {
        width: widths[props.size],
        position: 'absolute' as const,
        left: `${anchorPos.value.left}px`,
        top: `${anchorPos.value.top}px`
      }
    : { width: widths[props.size] }
)

function requestClose(): void {
  if (props.closable) emit('close')
}

function onBackdrop(e: MouseEvent): void {
  if (e.target === e.currentTarget) requestClose()
}

function onKeydown(e: KeyboardEvent): void {
  emit('keydown', e)
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    emit('confirm')
  }
}

watch(
  () => props.open,
  (open) => {
    if (open && !unregister) {
      if (anchored.value) {
        measure()
        window.addEventListener('resize', measure)
      }
      unregister = overlays.register(
        {
          id,
          kind: 'modal',
          closable: props.closable,
          close: requestClose,
          el: () => dialogRef.value,
          interceptEscape: () => props.interceptEscape?.() ?? false
        },
        props.initialFocus
      )
    } else if (!open && unregister) {
      window.removeEventListener('resize', measure)
      unregister()
      unregister = null
    }
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  window.removeEventListener('resize', measure)
  unregister?.()
  unregister = null
})
</script>

<template>
  <Teleport to="#overlays">
    <Transition name="base-modal">
      <div
        v-if="open"
        data-test="overlay"
        class="fixed inset-0"
        :class="
          anchored
            ? ''
            : anchor === 'top'
              ? 'flex items-start justify-center p-4 pt-[12vh]'
              : 'flex items-center justify-center p-4'
        "
        :style="{ zIndex }"
      >
        <div
          data-test="backdrop"
          class="absolute inset-0 bg-black"
          :style="{ opacity: backdropOpacity }"
          @click="onBackdrop"
        />
        <div
          ref="dialogRef"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="labelledBy ?? titleId"
          class="base-modal-dialog relative flex max-w-full flex-col overflow-hidden rounded-md border theme-border theme-bg-secondary shadow-[0_30px_80px_rgba(0,0,0,.5)]"
          :class="
            size === 'prefs'
              ? 'h-[min(765px,85vh)]'
              : size === 'update'
                ? 'h-[min(640px,85vh)]'
                : size === 'lg' || size === 'xl'
                ? 'h-[85vh]'
                : 'max-h-[85vh]'
          "
          :style="dialogStyle"
          @keydown="onKeydown"
        >
          <div
            class="flex h-[30px] flex-none items-center gap-2 border-b theme-border theme-bg-primary pl-3 pr-1.5"
          >
            <span
              :id="titleId"
              class="whitespace-nowrap text-[10px] font-medium uppercase tracking-[.1em] theme-text-secondary"
            >
              {{ title }}
            </span>
            <div class="flex min-w-0 flex-1 items-center gap-2"><slot name="header" /></div>
            <template v-if="closable">
              <span class="mx-1 h-3.5 w-px theme-border-bg" />
              <button
                type="button"
                aria-label="Close"
                data-focus-skip
                class="flex h-6 w-6 items-center justify-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
                @click="requestClose"
              >
                <X class="h-3 w-3" />
              </button>
            </template>
          </div>
          <div class="min-h-0 flex-1 overflow-auto"><slot /></div>
          <div
            v-if="$slots.footer"
            class="flex min-h-[36px] flex-none items-center justify-end gap-1.5 border-t theme-border theme-bg-primary px-3"
          >
            <slot name="footer" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.base-modal-enter-active,
.base-modal-leave-active {
  transition: opacity 120ms ease;
}
.base-modal-enter-active .base-modal-dialog,
.base-modal-leave-active .base-modal-dialog {
  transition: transform 120ms ease;
}
.base-modal-enter-from,
.base-modal-leave-to {
  opacity: 0;
}
.base-modal-enter-from .base-modal-dialog,
.base-modal-leave-to .base-modal-dialog {
  transform: translateY(4px);
}
@media (prefers-reduced-motion: reduce) {
  .base-modal-enter-active,
  .base-modal-leave-active,
  .base-modal-enter-active .base-modal-dialog,
  .base-modal-leave-active .base-modal-dialog {
    transition: none;
  }
}
</style>
