import { describe, it, expect } from 'vitest'
import { editorCommand } from '../editorCommand'

describe('editorCommand', () => {
  it('a known editor with a CLI runs its command; on macOS an app-only one opens with open -a', () => {
    expect(editorCommand('vscode', '', '/p/a.php', 'darwin')).toEqual({
      cmd: 'code',
      args: ['/p/a.php']
    })
    expect(editorCommand('phpstorm', '', '/p/a.php', 'darwin')).toEqual({
      cmd: 'open',
      args: ['-a', 'PhpStorm', '/p/a.php']
    })
  })
  it('a custom command runs as given; a custom app path opens with open -a', () => {
    expect(editorCommand('custom', 'nvim', '/p/a.php', 'darwin')).toEqual({
      cmd: 'nvim',
      args: ['/p/a.php']
    })
    expect(editorCommand('custom', '/Applications/Nova.app', '/p/a.php', 'darwin')).toEqual({
      cmd: 'open',
      args: ['-a', '/Applications/Nova.app', '/p/a.php']
    })
    expect(editorCommand('custom', '  /Applications/Nova.app/ ', '/p/a.php', 'darwin')).toEqual({
      cmd: 'open',
      args: ['-a', '/Applications/Nova.app', '/p/a.php']
    })
  })
  it('says why when there is nothing to run', () => {
    expect(editorCommand('custom', '  ', '/p/a.php', 'darwin')).toEqual({
      error: 'No custom editor command configured'
    })
    expect(editorCommand('nope' as never, '', '/p/a.php', 'darwin')).toEqual({
      error: 'Unknown editor: nope'
    })
  })
})
