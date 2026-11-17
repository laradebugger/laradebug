import { describe, it, expect, vi } from 'vitest'
import { addEditorCommands, scratchEditorCommands } from './editorKeybindings'

function fakeEditor() {
  return {
    createContextKey: vi.fn(),
    addCommand: vi.fn()
  }
}

describe('addEditorCommands', () => {
  it('registers every binding with the handler it was given', () => {
    const editor = fakeEditor()
    const run = vi.fn()
    const save = vi.fn()

    addEditorCommands(editor, [
      [1, run],
      [2, save]
    ])

    expect(editor.addCommand).toHaveBeenCalledTimes(2)
    expect(editor.addCommand.mock.calls[0].slice(0, 2)).toEqual([1, run])
    expect(editor.addCommand.mock.calls[1].slice(0, 2)).toEqual([2, save])
  })

  it('limits the bindings to the editor they were added to', () => {
    const editor = fakeEditor()

    addEditorCommands(editor, [[1, vi.fn()]])

    // Monaco only honours the binding while this context key is true, and the
    // key lives in this editor's own scope.
    const [contextKey, enabled] = editor.createContextKey.mock.calls[0]
    expect(enabled).toBe(true)
    expect(editor.addCommand.mock.calls[0][2]).toBe(contextKey)
  })

  it('gives each editor its own scope', () => {
    const first = fakeEditor()
    const second = fakeEditor()

    addEditorCommands(first, [[1, vi.fn()]])
    addEditorCommands(second, [[1, vi.fn()]])

    expect(first.addCommand.mock.calls[0][2]).not.toBe(second.addCommand.mock.calls[0][2])
  })
})

describe('scratchEditorCommands', () => {
  // Monaco's modifier and key codes, as the editor passes them in
  const keys = {
    KeyMod: { CtrlCmd: 2048, Shift: 1024, Alt: 512, WinCtrl: 256 },
    KeyCode: {
      Enter: 3,
      KeyS: 49,
      KeyE: 35,
      KeyT: 50,
      KeyO: 45,
      KeyI: 39,
      KeyK: 41,
      KeyL: 42,
      KeyF: 36,
      KeyA: 31,
      KeyD: 34,
      Slash: 90
    }
  }
  const actions = {
    execute: vi.fn(),
    save: vi.fn(),
    focusEditor: vi.fn(),
    focusOutput: vi.fn(),
    showShortcuts: vi.fn(),
    commandPalette: vi.fn(),
    clearOutput: vi.fn(),
    clearAllPanels: vi.fn(),
    openFileSearch: vi.fn(),
    autoLayout: vi.fn(),
    commentLine: vi.fn(),
    makeField: vi.fn()
  }
  const handlerFor = (binding: number) =>
    scratchEditorCommands(keys, actions).find(([k]) => k === binding)?.[1]

  it('gives ⌘K to the command palette and the clears to ⌃L / ⌃⇧L, never ⌘K to Clear', () => {
    const { KeyMod, KeyCode } = keys
    handlerFor(KeyMod.CtrlCmd | KeyCode.KeyK)!()
    expect(actions.commandPalette).toHaveBeenCalled()
    expect(actions.clearOutput).not.toHaveBeenCalled()
    handlerFor(KeyMod.WinCtrl | KeyCode.KeyL)!()
    expect(actions.clearOutput).toHaveBeenCalledTimes(1)
    handlerFor(KeyMod.WinCtrl | KeyMod.Shift | KeyCode.KeyL)!()
    expect(actions.clearAllPanels).toHaveBeenCalledTimes(1)
    expect(handlerFor(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyK)).toBeUndefined()
  })

  it('⌥⌘F makes the selection a field; ⌘⇧D stays the database drawer', () => {
    const { KeyMod, KeyCode } = keys
    handlerFor(KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyF)!()
    expect(actions.makeField).toHaveBeenCalled()
    expect(handlerFor(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyD)).toBeUndefined()
  })

  it('⌘⇧O focuses the output and ⌘T is left to the menu’s Find table, as in the menu', () => {
    const { KeyMod, KeyCode } = keys
    handlerFor(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyO)!()
    expect(actions.focusOutput).toHaveBeenCalledTimes(1)
    expect(handlerFor(KeyMod.CtrlCmd | KeyCode.KeyT)).toBeUndefined()
  })

  it('keeps the other bindings', () => {
    const { KeyMod, KeyCode } = keys
    handlerFor(KeyMod.CtrlCmd | KeyCode.Enter)!()
    expect(actions.execute).toHaveBeenCalled()
    handlerFor(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyF)!()
    expect(actions.openFileSearch).toHaveBeenCalled()
    handlerFor(KeyMod.CtrlCmd | KeyCode.Slash)!()
    expect(actions.commentLine).toHaveBeenCalled()
  })
})
