import { describe, it, expect, vi } from 'vitest'
import {
  isBlacklisted,
  withinProject,
  runRequestText,
  describeToolResult,
  createProjectTools
} from '../projectTools'
import { ToolRequests } from '../toolRequests'
import { EDIT_FIRST_MESSAGE } from '../../../../shared/types'
import { isDeclinedText, DECLINED_TEXT, CANCELLED_TEXT } from '../runSummary'
import { createMockExecutionResult } from '../../__tests__/testUtils'

describe('projectTools', () => {
  it('blocks secret files by name and pattern', () => {
    expect(isBlacklisted('.env')).toBe(true)
    expect(isBlacklisted('config/.env.local')).toBe(true)
    expect(isBlacklisted('storage/oauth-private.key')).toBe(true)
    expect(isBlacklisted('app/Models/User.php')).toBe(false)
  })

  it('keeps paths inside the project', () => {
    expect(withinProject('/proj', 'app/Models/User.php')).toBe('/proj/app/Models/User.php')
    expect(withinProject('/proj', '../other/x.php')).toBeNull()
    expect(withinProject('/proj', '/etc/passwd')).toBeNull()
    expect(withinProject('/proj', '/proj/routes/web.php')).toBe('/proj/routes/web.php')
  })

  it('turns a run outcome into text for the model', () => {
    expect(runRequestText({ type: 'deny' })).toBe('The user declined to run this code.')
    expect(runRequestText({ type: 'cancelled', reason: 'x' })).toBe(
      'The run was cancelled by the user.'
    )
    expect(
      runRequestText({ type: 'result', result: createMockExecutionResult({ status: 'ok' }) })
    ).toMatch(/^Status: ok/)
    expect(runRequestText({ type: 'allow', always: false })).toBe(
      'The run was cancelled by the user.'
    )
  })

  it('summarises tool outputs in one line', () => {
    expect(describeToolResult('read_file', { path: 'a.php', content: 'a\nb\nc' })).toBe('3 lines')
    expect(describeToolResult('list_directory', { path: 'app', files: [{}, {}] })).toBe('2 entries')
    expect(describeToolResult('find_file', { query: 'User', matches: ['a', 'b', 'c'] })).toBe(
      '3 matches'
    )
    expect(describeToolResult('execute_tinker', 'Status: ok (3 ms)\nResults:')).toBe(
      'Status: ok (3 ms)'
    )
    expect(describeToolResult('read_file', { error: 'Access denied' })).toBe('Access denied')
  })
  it('tells the model the deny message when there is one, else the declined text', () => {
    expect(runRequestText({ type: 'deny' })).toBe(DECLINED_TEXT)
    expect(runRequestText({ type: 'deny', message: EDIT_FIRST_MESSAGE })).toBe(EDIT_FIRST_MESSAGE)
  })

  it('recognises every text a declined run can come back as', () => {
    for (const t of [DECLINED_TEXT, CANCELLED_TEXT, EDIT_FIRST_MESSAGE]) {
      expect(isDeclinedText(t)).toBe(true)
    }
    expect(isDeclinedText('Status: ok (3 ms)')).toBe(false)
  })

  it('records a denied execute_tinker call id in the denied set', async () => {
    const requests = new ToolRequests()
    const seen: string[] = []
    requests.on('request', (r) => seen.push(r.id))
    const denied = new Set<string>()
    const tools = createProjectTools({ conversationId: 'c', requests } as never, '/proj', denied)
    const p = tools.execute_tinker.execute!({ code: '1' }, { toolCallId: 'tc1' } as never)
    await vi.waitFor(() => expect(seen).toEqual(['tc1']))
    requests.answer('tc1', { behavior: 'deny' })
    expect(await p).toBe(DECLINED_TEXT)
    expect(denied.has('tc1')).toBe(true)
    requests.stop()
  })
})
