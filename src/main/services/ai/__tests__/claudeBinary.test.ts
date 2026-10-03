import { describe, it, expect } from 'vitest'
import { parseAuthStatus, CLAUDE_PATH_PATTERN } from '../claudeBinary'

describe('parseAuthStatus', () => {
  it('reads loggedIn from the JSON the CLI prints', () => {
    expect(parseAuthStatus('{\n  "loggedIn": true,\n  "authMethod": "claude.ai"\n}')).toBe(true)
    expect(parseAuthStatus('{"loggedIn":false}')).toBe(false)
  })
  it('returns null for anything else', () => {
    expect(parseAuthStatus('Not logged in')).toBeNull()
    expect(parseAuthStatus('')).toBeNull()
  })
})

describe('CLAUDE_PATH_PATTERN', () => {
  it('accepts normal install paths and rejects shell metacharacters', () => {
    expect(CLAUDE_PATH_PATTERN.test('/Users/me/.local/bin/claude')).toBe(true)
    expect(CLAUDE_PATH_PATTERN.test('/opt/homebrew/bin/claude')).toBe(true)
    expect(CLAUDE_PATH_PATTERN.test("/tmp/x'; rm -rf ~; '/claude")).toBe(false)
    expect(CLAUDE_PATH_PATTERN.test('/tmp/a b/claude')).toBe(false)
  })
})
