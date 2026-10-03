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
