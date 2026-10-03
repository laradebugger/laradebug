import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useAI } from './useAI'
import { useAIStore } from '../stores/aiStore'
import { useProjectStore } from '../stores/projectStore'
import type { ToolRequest } from '@shared/types'

const api = {
  onAIStreamChunk: vi.fn(() => () => {}),
  onAIStreamError: vi.fn(() => () => {}),
  onAIToolRequest: vi.fn(() => () => {}),
  onAIToolRequestWithdrawn: vi.fn(() => () => {}),
  onAIToolActivity: vi.fn(() => () => {}),
  aiResolveToolResult: vi.fn(async () => {}),
  aiAnswerToolRequest: vi.fn(async () => {}),
  startSession: vi.fn(async () => 'sess-1'),
  executeCode: vi.fn(async () => ({
    status: 'ok',
    resultMode: 'all',
    blocks: [],
    exception: null,
    parseError: null,
    notices: [],
    sqlQueries: [],
    httpRequests: [],
    stderr: '',
    exitCode: 0,
    executionTime: 5,
    output: ''
  })),
  platform: 'darwin'
}

function runRequest(projectPath?: string): ToolRequest {
  return {
    id: 'run-1',
    conversationId: 'c1',
    kind: 'run',
    toolName: 'execute_tinker',
    input: { code: '1 + 1' },
    canAlwaysAllow: false,
    description: 'Run PHP in Tinker',
    projectPath
  }
}

describe('useAI.approveRun', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = api as unknown as typeof window.electronAPI
  })

  it('answers the model with an error instead of freezing when no project is open', async () => {
    const aiStore = useAIStore()
    aiStore.conversationId = 'c1'
    aiStore.isWaiting = true
    aiStore.addToolRequest(runRequest('/gone'))
    const { approveRun } = useAI()

    await approveRun('run-1')

    expect(api.executeCode).not.toHaveBeenCalled()
    expect(api.aiResolveToolResult).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({ status: 'error', stderr: expect.stringMatching(/No project/) })
    )
    expect(aiStore.toolRequests).toEqual([])
  })

  it('runs in the project the request came from, not the active one', async () => {
    const projectStore = useProjectStore()
    projectStore.projects = [
      { id: 'a', name: 'A', path: '/a', lastOpened: '' },
      { id: 'b', name: 'B', path: '/b', lastOpened: '' }
    ]
    projectStore.setActiveProject(projectStore.projects[1])
    const aiStore = useAIStore()
    aiStore.conversationId = 'c1'
    aiStore.isWaiting = true
    aiStore.addToolRequest(runRequest('/a'))
    const { approveRun } = useAI()

    await approveRun('run-1')

    expect(api.startSession).toHaveBeenCalledWith('/a')
    expect(api.executeCode).toHaveBeenCalledWith('sess-1', '1 + 1', expect.anything())
    expect(api.aiResolveToolResult).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({ status: 'ok' })
    )
  })
})
