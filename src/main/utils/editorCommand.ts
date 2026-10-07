import { EXTERNAL_EDITOR_OPTIONS, type ExternalEditor } from '../../shared/types'

// macOS app names for editors that may not have their CLI on the PATH
const MAC_APP: Partial<Record<ExternalEditor, string>> = {
  phpstorm: 'PhpStorm',
  zed: 'Zed',
  sublime: 'Sublime Text',
  atom: 'Atom'
}

/**
 * What to spawn to open a file in the chosen editor. A custom value is a command on the PATH
 * (`nvim`), or on macOS an app bundle path (`/Applications/Nova.app`), which opens with `open -a`.
 */
export function editorCommand(
  editor: ExternalEditor,
  custom: string,
  file: string,
  platform: NodeJS.Platform = process.platform
): { cmd: string; args: string[] } | { error: string } {
  if (editor === 'custom') {
    const value = custom.trim().replace(/\/+$/, '')
    if (!value) return { error: 'No custom editor command configured' }
    if (platform === 'darwin' && /\.app$/i.test(value)) {
      return { cmd: 'open', args: ['-a', value, file] }
    }
    return { cmd: value, args: [file] }
  }
  const option = EXTERNAL_EDITOR_OPTIONS.find((e) => e.value === editor)
  if (!option) return { error: `Unknown editor: ${editor}` }
  if (platform === 'darwin' && MAC_APP[editor]) {
    return { cmd: 'open', args: ['-a', MAC_APP[editor]!, file] }
  }
  return { cmd: option.command, args: [file] }
}
