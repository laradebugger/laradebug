/**
 * Monaco's `addCommand` registers a keybinding for every editor on the page,
 * and the editor mounted last wins. With the scratch editor and the raw SQL
 * editor both mounted, Cmd+Enter in one could run the other.
 *
 * A context key created on an editor only exists in that editor's scope, so
 * passing it as the command's context ties the binding to that one editor.
 */
export interface KeybindingTarget {
  createContextKey(key: string, defaultValue: boolean): unknown
  addCommand(keybinding: number, handler: () => void, context?: string): unknown
}

export type EditorCommand = [keybinding: number, handler: () => void]

let scopeCounter = 0

export function addEditorCommands(editor: KeybindingTarget, commands: EditorCommand[]): void {
  const scope = `laradebugEditor${++scopeCounter}`
  editor.createContextKey(scope, true)

  for (const [keybinding, handler] of commands) {
    editor.addCommand(keybinding, handler, scope)
  }
}

/** Monaco's modifier and key code tables, as `handleEditorMount` receives them. */
export interface MonacoKeys {
  KeyMod: { CtrlCmd: number; Shift: number; Alt: number; WinCtrl: number }
  KeyCode: Record<string, number>
}

export interface ScratchEditorActions {
  execute: () => void
  save: () => void
  focusEditor: () => void
  focusOutput: () => void
  showShortcuts: () => void
  commandPalette: () => void
  clearOutput: () => void
  clearAllPanels: () => void
  openFileSearch: () => void
  autoLayout: () => void
  commentLine: () => void
  makeField?: () => void
}

/**
 * The scratch editor's bindings. They mirror the application menu (`main/menu.ts`), so the key
 * does the same thing whether Monaco or the menu sees it first: ⌘K is the palette, the clears
 * are on Control-L (`WinCtrl` is the Control key on macOS).
 */
export function scratchEditorCommands(
  { KeyMod, KeyCode }: MonacoKeys,
  a: ScratchEditorActions
): EditorCommand[] {
  return [
    [KeyMod.CtrlCmd | KeyCode.Enter, a.execute],
    [KeyMod.CtrlCmd | KeyCode.KeyS, a.save],
    // Monaco's "Find with Selection" — restore the previous file instead
    [KeyMod.CtrlCmd | KeyCode.KeyE, a.focusEditor],
    // ⌘⇧O as in the menu; ⌘T is the menu's Find table, so the editor leaves it alone
    [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyO, a.focusOutput],
    [KeyMod.CtrlCmd | KeyCode.KeyI, a.showShortcuts],
    [KeyMod.CtrlCmd | KeyCode.KeyK, a.commandPalette],
    [KeyMod.WinCtrl | KeyCode.KeyL, a.clearOutput],
    [KeyMod.WinCtrl | KeyMod.Shift | KeyCode.KeyL, a.clearAllPanels],
    // Monaco's default: format document — the project file search instead
    [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyF, a.openFileSearch],
    [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyA, a.autoLayout],
    [KeyMod.CtrlCmd | KeyCode.Slash, a.commentLine],
    ...(a.makeField
      ? ([[KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyF, a.makeField]] as EditorCommand[])
      : [])
  ]
}
