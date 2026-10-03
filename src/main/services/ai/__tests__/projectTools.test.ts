import { describe, it, expect } from 'vitest'
import { isBlacklisted, withinProject, runRequestText, describeToolResult } from '../projectTools'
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
})
