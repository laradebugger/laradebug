import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ToolRequestCard from './ToolRequestCard.vue'
import type { ToolRequest } from '@shared/types'

function request(overrides: Partial<ToolRequest>): ToolRequest {
  return {
    id: 'r',
    conversationId: 'c',
    kind: 'permission',
    toolName: 'Bash',
    input: {},
    canAlwaysAllow: false,
    description: '',
    ...overrides
  }
}

describe('ToolRequestCard', () => {
  it('shows a run request with the code and a Run button', async () => {
    const w = mount(ToolRequestCard, {
      props: {
        request: request({
          kind: 'run',
          toolName: 'execute_tinker',
          input: { code: 'User::count();' },
          description: 'Run PHP in Tinker'
        }),
        busy: false
      }
    })
    expect(w.text()).toContain('User::count();')
    await w.get('[data-test="run"]').trigger('click')
    expect(w.emitted('run')).toEqual([['r']])
  })

  it('shows an edit as old and new text', () => {
    const w = mount(ToolRequestCard, {
      props: {
        request: request({
          toolName: 'Edit',
          description: 'Edit app/Models/User.php',
          input: { file_path: '/p/app/Models/User.php', old_string: 'foo', new_string: 'bar' }
        }),
        busy: false
      }
    })
    expect(w.get('[data-test="old"]').text()).toBe('foo')
    expect(w.get('[data-test="new"]').text()).toBe('bar')
  })

  it('offers Always allow only when the SDK can remember it', async () => {
    const w = mount(ToolRequestCard, {
      props: {
        request: request({
          toolName: 'Bash',
          input: { command: 'npm test' },
          canAlwaysAllow: true,
          description: 'Run a command'
        }),
        busy: false
      }
    })
    expect(w.text()).toContain('npm test')
    await w.get('[data-test="always"]').trigger('click')
    expect(w.emitted('allow')).toEqual([['r', true]])
    const w2 = mount(ToolRequestCard, {
      props: { request: request({ canAlwaysAllow: false }), busy: false }
    })
    expect(w2.find('[data-test="always"]').exists()).toBe(false)
  })

  it('denies', async () => {
    const w = mount(ToolRequestCard, { props: { request: request({}), busy: false } })
    await w.get('[data-test="deny"]').trigger('click')
    expect(w.emitted('deny')).toEqual([['r']])
  })
})
