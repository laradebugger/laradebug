import { describe, it, expect, vi } from 'vitest'
import { addEditorCommands } from './editorKeybindings'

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
