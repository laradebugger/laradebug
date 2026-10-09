import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import UserMessage from './UserMessage.vue'

const msg = (attachments: unknown[]) => ({
  id: 'u1',
  role: 'user' as const,
  content: 'what is this',
  timestamp: '',
  attachments
})

describe('UserMessage', () => {
  it('shows an image it sent as a thumbnail, and says so when the image was not kept', () => {
    const w = mount(UserMessage, {
      props: {
        message: msg([
          {
            kind: 'image' as const,
            name: 'shot.png',
            mediaType: 'image/png' as const,
            bytes: 2048,
            data: 'iVBORw0KGgo='
          }
        ]) as never
      }
    })
    expect(w.get('[data-test="message-image"]').attributes('src')).toBe(
      'data:image/png;base64,iVBORw0KGgo='
    )
    const kept = mount(UserMessage, {
      props: {
        message: msg([
          { kind: 'image', name: 'shot.png', mediaType: 'image/png', bytes: 2048 }
        ]) as never
      }
    })
    expect(kept.find('[data-test="message-image"]').exists()).toBe(false)
    expect(kept.text()).toContain('image not kept')
  })
})
