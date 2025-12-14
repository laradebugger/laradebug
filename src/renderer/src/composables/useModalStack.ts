import { ref, computed } from 'vue'
import type {
  ModalInstance,
  PanelType,
  SQLQuery,
  DebuggerEvent,
  PailLogEntry,
  HttpRequest,
  OutputData
} from '../../../shared/types'

// Global state shared across all components using this composable
const modalStack = ref<ModalInstance[]>([])

let idCounter = 0
function generateId(): string {
  return `modal-${++idCounter}-${Date.now()}`
}

export function useModalStack() {
  const hasModals = computed(() => modalStack.value.length > 0)
  const topModal = computed(() => modalStack.value[modalStack.value.length - 1] || null)
  const stackLength = computed(() => modalStack.value.length)

  function getZIndex(modalId: string): number {
    const index = modalStack.value.findIndex((m) => m.id === modalId)
    return 50 + (index + 1) * 10
  }

  function getBackdropOpacity(): number {
    return Math.min(0.5 + modalStack.value.length * 0.1, 0.9)
  }

  function pushDetailModal(
    panelType: PanelType,
    data: SQLQuery | DebuggerEvent | PailLogEntry | HttpRequest | OutputData,
    title: string,
    index?: number
  ): string {
    const id = generateId()
    const modal: ModalInstance = {
      id,
      type: 'detail',
      panelType,
      data,
      title,
      index
    }
    modalStack.value.push(modal)
    return id
  }

  function pushSearchModal(
    panelType: PanelType,
    items: Array<SQLQuery | DebuggerEvent | PailLogEntry | HttpRequest>,
    title: string
  ): string {
    const id = generateId()
    // For search modals, we store the items array as the data
    // The search modal component will handle the array differently
    const modal: ModalInstance = {
      id,
      type: 'search',
      panelType,
      data: { items, panelType, title } as unknown as OutputData, // Type coercion for flexibility
      title
    }
    modalStack.value.push(modal)
    return id
  }

  function popModal(id?: string): void {
    if (id) {
      const index = modalStack.value.findIndex((m) => m.id === id)
      if (index !== -1) {
        modalStack.value.splice(index, 1)
      }
    } else if (modalStack.value.length > 0) {
      modalStack.value.pop()
    }
  }

  function closeTopModal(): void {
    if (modalStack.value.length > 0) {
      modalStack.value.pop()
    }
  }

  function closeAll(): void {
    modalStack.value = []
  }

  function isTopModal(id: string): boolean {
    return topModal.value?.id === id
  }

  return {
    // State
    modalStack,
    hasModals,
    topModal,
    stackLength,

    // Methods
    getZIndex,
    getBackdropOpacity,
    pushDetailModal,
    pushSearchModal,
    popModal,
    closeTopModal,
    closeAll,
    isTopModal
  }
}
