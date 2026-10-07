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

  it('a class created while the app is open shows up: the list is fetched again after 30 s', async () => {
    vi.useFakeTimers()
    try {
      project = 'a'
      const p = provider()
      expect(await labels(p, 'Al')).toContain('Alpha')
      classesFor.a = [...classesFor.a, cls('App\\Support\\Money')]
      expect(await labels(p, 'Mo')).not.toContain('Money') // still the list from a moment ago
      vi.advanceTimersByTime(31_000)
      // answered at once from the old list while the new one loads in the background
      expect(await labels(p, 'Mo')).not.toContain('Money')
      await vi.runAllTimersAsync()
      expect(await labels(p, 'Mo')).toContain('Money')
      expect(getClasses).toHaveBeenCalledTimes(2) // the load at creation (the first request waits for it), one refresh
    } finally {
      vi.useRealTimers()
    }
  })

  it('a class is matched on its short name first, so Mone ranks App\\Support\\Money above Monolog', async () => {
    project = 'a'
    classesFor.a = [cls('App\\Support\\Money')]
    const p = provider()
    const list = (await p.provideCompletionItems(
      model('Mone'),
      at('Mone'),
      {} as never,
      {} as never
    )) as {
      suggestions: { label: { label: string } | string; filterText?: string }[]
    }
    const money = list.suggestions.find(
      (s) => typeof s.label !== 'string' && s.label.label === 'Money'
    )!
    expect(money.filterText?.startsWith('Money')).toBe(true)
    expect(money.filterText).toContain('App\\Support\\Money')
  })

  describe('a model after ::', () => {
    const m = (name: string, declaringClass: string, isStatic = true): MethodInfo => ({
      name,
      parameters: [],
      returnType: null,
      visibility: 'public',
      isStatic,
      declaringClass
    })
    const MODEL = 'Illuminate\\Database\\Eloquent\\Model'
    const BUILDER = 'Illuminate\\Database\\Eloquent\\Builder'
    const providerFor = () =>
      createPhpCompletionProvider(
        async () => [cls('App\\Models\\Project')],
        async () => [
          m('active', 'App\\Models\\Project'),
          m('archive', 'App\\Models\\Project'),
          m('all', MODEL),
          m('bootHasEvents', MODEL),
          m('setConnectionResolver', MODEL),
          m('withoutEvents', MODEL)
        ],
        async () => [],
        facades,
        async () => [
          m('where', BUILDER),
          m('find', BUILDER),
          m('lockForUpdate', BUILDER),
          m('addNestedHavingQuery', BUILDER)
        ],
        async () => [],
        monaco,
        () => 'a'
      )

    it('opens on your scopes and methods, then the everyday calls; no plumbing, no rare builder calls', async () => {
      const names = await labels(providerFor(), 'Project::')
      expect(names.slice(0, 2)).toEqual(['active', 'archive'])
      expect(names).toEqual(expect.arrayContaining(['all', 'where', 'find']))
      for (const hidden of [
        'bootHasEvents',
        'setConnectionResolver',
        'addNestedHavingQuery',
        'lockForUpdate',
        'withoutEvents'
      ])
        expect(names, hidden).not.toContain(hidden)
    })

    it('two letters in, the rest of the builder is there too, the plumbing still is not', async () => {
      expect(await labels(providerFor(), 'Project::lo')).toContain('lockForUpdate')
      expect(await labels(providerFor(), 'Project::bo')).not.toContain('bootHasEvents')
      expect(await labels(providerFor(), 'Project::ad')).not.toContain('addNestedHavingQuery')
    })
  })

  describe('a model instance after ->', () => {
    const m = (name: string, declaringClass: string): MethodInfo => ({
      name,
      parameters: [],
      returnType: null,
      visibility: 'public',
      isStatic: false,
      declaringClass
    })
    const MODEL = 'Illuminate\\Database\\Eloquent\\Model'
    const providerFor = () =>
      createPhpCompletionProvider(
        async () => [cls('App\\Models\\Project')],
        async () => [
          m('archive', 'App\\Models\\Project'),
          m('getTitleAttribute', 'App\\Models\\Project'),
          m('setTitleAttribute', 'App\\Models\\Project'),
          m('save', MODEL),
          m('getTable', MODEL),
          m('setTable', MODEL),
          m('touchOwners', MODEL)
        ],
        async () => [],
        facades,
        async () => [],
        async () =>
          [
            { name: 'title', type: 'attribute' },
            { name: 'owner', type: 'relationship' }
          ] as never,
        monaco,
        () => 'a'
      )
    const code = '$p = Project::first(); $p->'

    it('properties, then your methods, then the everyday calls; no plumbing, nothing rare', async () => {
      const names = await labels(providerFor(), code)
      expect(names).toEqual(expect.arrayContaining(['title', 'owner', 'archive', 'save']))
      // an old-style accessor or mutator is the property itself (title), not a method to call
      for (const hidden of [
        'setTable',
        'touchOwners',
        'getTable',
        'getTitleAttribute',
        'setTitleAttribute'
      ])
        expect(names, hidden).not.toContain(hidden)
    })

    it('two letters in, the rest is there, the plumbing still is not', async () => {
      expect(await labels(providerFor(), code + 'ge')).toContain('getTable')
      expect(await labels(providerFor(), code + 'se')).not.toContain('setTable')
    })
  })
})
