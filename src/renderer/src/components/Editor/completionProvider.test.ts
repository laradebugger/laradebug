import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPhpCompletionProvider, type CompletionDeps } from './completionProvider'
import type { ClassInfo, FacadeInfo } from '@shared/types'
import { MEMBERS, PROPS } from './completion/testProject'

// Only what the provider reads from Monaco
const monaco = {
  languages: {
    CompletionItemKind: new Proxy({}, { get: (_t, k) => String(k) }),
    CompletionItemInsertTextRule: { InsertAsSnippet: 4 }
  }
} as never

function model(text: string) {
  const lines = text.split('\n')
  return {
    getLineContent: (n: number) => lines[n - 1],
    getValue: () => text,
    getValueInRange: () => text,
    getWordUntilPosition: () => {
      const m = /\w*$/.exec(lines[lines.length - 1])!
      const len = lines[lines.length - 1].length
      return { word: m[0], startColumn: len - m[0].length + 1, endColumn: len + 1 }
    }
  } as never
}
const at = (text: string) => {
  const lines = text.split('\n')
  return { lineNumber: lines.length, column: lines[lines.length - 1].length + 1 } as never
}

const cls = (name: string, isVendor = false): ClassInfo =>
  ({
    name,
    shortName: name.split('\\').pop()!,
    namespace: name.split('\\').slice(0, -1).join('\\'),
    filePath: '',
    isVendor
  }) as ClassInfo

const FACADES: FacadeInfo[] = [
  {
    name: 'Http',
    fullName: 'Illuminate\\Support\\Facades\\Http',
    accessorClass: 'Illuminate\\Http\\Client\\Factory'
  },
  {
    name: 'DB',
    fullName: 'Illuminate\\Support\\Facades\\DB',
    accessorClass: 'Illuminate\\Database\\DatabaseManager'
  },
  {
    name: 'Payments',
    fullName: 'App\\Facades\\Payments',
    accessorClass: 'App\\Services\\Payments\\StripeGateway'
  },
  { name: 'Str', fullName: 'Illuminate\\Support\\Str', accessorClass: 'Illuminate\\Support\\Str' }
] as FacadeInfo[]

describe('createPhpCompletionProvider', () => {
  let project: string | undefined
  let classesFor: Record<string, ClassInfo[]>
  const getClasses = vi.fn(async () => (project ? classesFor[project] : []))
  const getMembers = vi.fn(async (c: string) => MEMBERS[c] ?? null)
  const getStringKeys = vi.fn(async (kind: string) =>
    kind === 'config'
      ? ['app', 'app.name', 'app.env', 'database.default']
      : kind === 'route'
        ? ['home', 'invoices.show']
        : []
  )

  beforeEach(() => {
    project = undefined
    classesFor = {
      a: [
        cls('App\\Models\\User'),
        cls('App\\Models\\Invoice'),
        cls('App\\Models\\Deployment'),
        cls('App\\Enums\\InvoiceStatus'),
        cls('App\\Services\\Payments\\StripeGateway'),
        cls('App\\Models\\Alpha')
      ],
      b: [cls('App\\Models\\Beta')]
    }
    getClasses.mockClear()
    getMembers.mockClear()
  })

  const deps = (): CompletionDeps => ({
    getClasses,
    getFunctions: async () => [],
    getFacades: async () => FACADES,
    getMembers,
    getModelProperties: async (c) => PROPS[c] ?? [],
    getStringKeys,
    projectKey: () => project
  })
  const provider = () => createPhpCompletionProvider(deps(), monaco)
  type Result = {
    suggestions: { label: string | { label: string }; filterText?: string; sortText?: string }[]
    incomplete?: boolean
  }
  const list = async (p: ReturnType<typeof provider>, text: string) =>
    (await p.provideCompletionItems(model(text), at(text), {} as never, {} as never)) as Result
  const name = (s: Result['suggestions'][number]) =>
    typeof s.label === 'string' ? s.label : s.label.label
  const labels = async (p: ReturnType<typeof provider>, text: string) =>
    (await list(p, text)).suggestions.map(name)

  describe('loading', () => {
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
        // the load at creation (the first request waits for it), one refresh
        expect(getClasses).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    })

    it('a project that does not load is retried at most every 10 s, not on every keystroke', async () => {
      vi.useFakeTimers()
      try {
        project = 'broken'
        classesFor.broken = []
        const p = provider()
        await vi.runAllTimersAsync()
        await labels(p, 'A')
        await labels(p, 'Ap')
        await labels(p, 'App')
        expect(getClasses).toHaveBeenCalledTimes(1) // the load at creation, nothing since
        vi.advanceTimersByTime(10_001)
        await labels(p, 'Appl')
        expect(getClasses).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    })

    it("a class's members are asked once while the list is fresh", async () => {
      project = 'a'
      const p = provider()
      await labels(p, 'now()->')
      await labels(p, 'now()->ad')
      expect(
        getMembers.mock.calls.filter(([c]) => c === 'Illuminate\\Support\\Carbon')
      ).toHaveLength(1)
    })
  })

  describe('where the cursor is', () => {
    it('a class is matched on its short name first, so Mone ranks App\\Support\\Money above Monolog', async () => {
      project = 'a'
      classesFor.a = [cls('App\\Support\\Money')]
      const s = (await list(provider(), 'Mone')).suggestions.find((x) => name(x) === 'Money')!
      expect(s.filterText?.startsWith('Money')).toBe(true)
      expect(s.filterText).toContain('App\\Support\\Money')
    })

    it('a comment or a plain string offers nothing', async () => {
      project = 'a'
      expect(await labels(provider(), '// find the Inv')).toEqual([])
      expect(await labels(provider(), "echo 'Inv")).toEqual([])
    })

    it('a key argument offers its keys, the range covering what is typed inside the quotes', async () => {
      project = 'a'
      const text = "config('app."
      const res = (await provider().provideCompletionItems(
        model(text),
        at(text),
        {} as never,
        {} as never
      )) as {
        suggestions: { label: string; range: { startColumn: number; endColumn: number } }[]
      }
      expect(res.suggestions.map((s) => s.label)).toEqual(
        expect.arrayContaining(['app.name', 'app.env'])
      )
      expect(res.suggestions[0].range).toMatchObject({ startColumn: 9, endColumn: 13 })
      expect(await labels(provider(), "route('")).toEqual(['home', 'invoices.show'])
    })

    it('interpolation in a double-quoted string completes like code', async () => {
      project = 'a'
      const names = await labels(
        provider(),
        '$invoice = Invoice::first();\necho "Total {$invoice->'
      )
      expect(names).toEqual(expect.arrayContaining(['paid_at', 'customer']))
      expect(
        await labels(provider(), '$invoice = Invoice::first();\necho "Total $invoice->')
      ).toContain('paid_at')
    })

    it('a lookup that throws never breaks completion: it offers nothing', async () => {
      project = 'a'
      const p = createPhpCompletionProvider(
        {
          ...deps(),
          getModelProperties: () => {
            throw new Error('boom')
          }
        },
        monaco
      )
      const res = await list(p, '$invoice = Invoice::first();\n$invoice->')
      expect(res.suggestions).toEqual([])
    })

    it('after -> on something unknown: nothing, never every class', async () => {
      project = 'a'
      const res = await list(provider(), '$nope->')
      expect(res.suggestions).toEqual([])
      expect(res.incomplete).toBe(true)
    })
  })

  describe('by type', () => {
    it('now()-> is Carbon', async () => {
      project = 'a'
      expect(await labels(provider(), 'now()->')).toEqual(
        expect.arrayContaining(['year', 'addDays', 'format'])
      )
    })

    it('a model before ::: its scopes first, the everyday calls, no plumbing', async () => {
      project = 'a'
      const res = await list(provider(), 'Invoice::')
      const sorted = [...res.suggestions].sort((x, y) =>
        (x.sortText ?? '').localeCompare(y.sortText ?? '')
      )
      const names = sorted.map(name)
      expect(names[0]).toBe('active')
      expect(names).toEqual(expect.arrayContaining(['all', 'query', 'where', 'first', 'class']))
      expect(names).not.toContain('lockForUpdate')
      expect(await labels(provider(), 'Invoice::lo')).toContain('lockForUpdate')
    })

    it('a model instance across lines: properties, relations, everyday calls', async () => {
      project = 'a'
      const names = await labels(provider(), '$invoice = Invoice::first();\n$invoice->')
      expect(names).toEqual(expect.arrayContaining(['paid_at', 'customer', 'lines()', 'save']))
    })

    it('a chain over several lines resolves: the builder of a relation', async () => {
      project = 'a'
      const names = await labels(
        provider(),
        '$invoice = Invoice::first();\n$invoice->lines()\n    ->'
      )
      expect(names).toEqual(expect.arrayContaining(['create', 'where']))
    })

    it('an enum before :: offers its cases', async () => {
      project = 'a'
      expect(await labels(provider(), 'InvoiceStatus::')).toEqual(
        expect.arrayContaining(['Draft', 'from', 'DEFAULT'])
      )
    })

    it('a facade before :: offers its own and its accessor methods; Str is a class, not a facade', async () => {
      project = 'a'
      expect(await labels(provider(), 'Http::')).toContain('withToken')
      expect(await labels(provider(), 'Payments::')).toEqual(
        expect.arrayContaining(['charge', 'client'])
      )
      expect(await labels(provider(), 'Str::')).toContain('of')
    })
  })
})
