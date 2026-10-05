import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { AIAttachment } from '@shared/types'
import AskButton from './AskButton.vue'
import { useAIStore } from '../../stores/aiStore'

const attachment: AIAttachment = {
  kind: 'query',
  runId: 'run_1',
  index: 0,
  query: { query: 'select 1', bindings: [], time: 1 }
}

describe('AskButton', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = {} as never
  })

  it('attaches the item, opens the column and asks for focus, without reaching the row', async () => {
    const store = useAIStore()
    const rowClick = vi.fn()
    const w = mount({
      components: { AskButton },
      setup: () => ({ attachment: () => attachment, rowClick }),
      template: '<div @click="rowClick"><AskButton :attachment="attachment" /></div>'
    })
    const button = w.get('[data-test="ask"]')
    expect(button.attributes('aria-label')).toBe('Ask the assistant about this')
    const before = store.focusRequest
    await button.trigger('click')
    expect(store.focused.map((c) => c.attachment.kind)).toEqual(['query'])
    expect(store.showPanel).toBe(true)
    expect(store.focusRequest).toBe(before + 1)
    expect(rowClick).not.toHaveBeenCalled()
  })
})
