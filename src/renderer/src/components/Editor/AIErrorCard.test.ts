import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import AIErrorCard from './AIErrorCard.vue'

describe('AIErrorCard', () => {
  it('offers Try again on every kind and a smaller model on a limit', async () => {
    setActivePinia(createPinia())
    const network = mount(AIErrorCard, {
      props: {
        error: { kind: 'network', message: 'x', provider: 'anthropic' },
        canRetry: true,
        loginCommand: null
      }
    })
    expect(network.find('[data-test="error-retry"]').exists()).toBe(true)
    expect(network.find('[data-test="error-smaller-model"]').exists()).toBe(false)
    const limit = mount(AIErrorCard, {
      props: {
        error: {
          kind: 'rate-limit',
          message: 'x',
          provider: 'claude-code',
          resetsAt: Date.now() + 60000
        },
        canRetry: true,
        loginCommand: null
      }
    })
    expect(limit.find('[data-test="error-smaller-model"]').exists()).toBe(true)
    await limit.get('[data-test="error-smaller-model"]').trigger('click')
    expect(limit.emitted('switchModel')).toHaveLength(1)
  })
})
