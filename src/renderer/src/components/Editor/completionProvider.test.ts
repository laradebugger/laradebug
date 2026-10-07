import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPhpCompletionProvider } from './completionProvider'
import type { ClassInfo, FacadeInfo, MethodInfo } from '@shared/types'

// Only what the provider reads from Monaco
const monaco = {
  languages: {
    CompletionItemKind: new Proxy({}, { get: (_t, k) => String(k) }),
    CompletionItemInsertTextRule: { InsertAsSnippet: 4 }
  }
} as never

function model(text: string) {
  return {
    getLineContent: () => text,
    getValue: () => text,
    getWordUntilPosition: () => {
      const m = /\w*$/.exec(text)!
      return { word: m[0], startColumn: text.length - m[0].length + 1, endColumn: text.length + 1 }
    }
  } as never
}
const at = (text: string) => ({ lineNumber: 1, column: text.length + 1 }) as never

const cls = (name: string): ClassInfo =>
  ({
    name,
    shortName: name.split('\\').pop()!,
    namespace: name.split('\\').slice(0, -1).join('\\'),
    filePath: '',
    isVendor: false
  }) as ClassInfo

describe('createPhpCompletionProvider', () => {
  let project: string | undefined
  let classesFor: Record<string, ClassInfo[]>
  const getClasses = vi.fn(async () => (project ? classesFor[project] : []))
  const facades = vi.fn(async (): Promise<FacadeInfo[]> => [])
  const none = vi.fn(async () => [] as MethodInfo[])

  beforeEach(() => {
    project = undefined
    classesFor = { a: [cls('App\\Models\\Alpha')], b: [cls('App\\Models\\Beta')] }
    getClasses.mockClear()
  })

  const provider = () =>
    createPhpCompletionProvider(
      getClasses,
      none,
      async () => [],
      facades,
      none,
      async () => [],
      monaco,
      () => project
    )
  const labels = async (p: ReturnType<typeof provider>, text: string) =>
    (
      (await p.provideCompletionItems(model(text), at(text), {} as never, {} as never)) as {
        suggestions: { label: string | { label: string } }[]
      }
    ).suggestions.map((s) => (typeof s.label === 'string' ? s.label : s.label.label))

  it('a first load with no project open is tried again once one is', async () => {
    const p = provider()
    await new Promise((r) => setTimeout(r, 0)) // the load at creation has finished, empty
    project = 'a'
    expect(await labels(p, 'Alp')).toContain('Alpha')
  })

  it('a project switch drops the classes of the last project and loads the new ones', async () => {
    project = 'a'
    const p = provider()
    expect(await labels(p, 'Al')).toContain('Alpha')
    project = 'b'
    const after = await labels(p, 'Be')
    expect(after).toContain('Beta')
    expect(after).not.toContain('Alpha')
  })
})
