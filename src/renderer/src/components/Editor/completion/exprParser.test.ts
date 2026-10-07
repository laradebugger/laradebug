import { describe, it, expect } from 'vitest'
import { parseAccess, parseChain } from './exprParser'

const chainOf = (text: string) => parseAccess(text)?.chain

describe('parseAccess', () => {
  it('reads the operator and what is typed after it', () => {
    expect(parseAccess('$user->')).toMatchObject({ operator: '->', partial: '' })
    expect(parseAccess('$user?->na')).toMatchObject({ operator: '?->', partial: 'na' })
    expect(parseAccess('User::fi')).toMatchObject({ operator: '::', partial: 'fi' })
    expect(parseAccess('$x = 1;')).toBeNull()
  })

  it('a variable, a static call, a helper call, new, parentheses', () => {
    expect(chainOf('$user->')).toEqual({ base: { kind: 'var', name: 'user' }, steps: [] })
    expect(chainOf('User::query()->')).toEqual({
      base: { kind: 'static', class: 'User', name: 'query', call: true, args: '' },
      steps: []
    })
    expect(chainOf('now()->')).toEqual({ base: { kind: 'func', name: 'now', args: '' }, steps: [] })
    expect(chainOf('(new \\App\\Support\\Money)->')).toEqual({
      base: { kind: 'new', class: '\\App\\Support\\Money', args: '' },
      steps: []
    })
    expect(chainOf('InvoiceStatus::Draft->')).toEqual({
      base: { kind: 'static', class: 'InvoiceStatus', name: 'Draft', call: false, args: '' },
      steps: []
    })
    expect(chainOf('User::')).toEqual({ base: { kind: 'class', name: 'User' }, steps: [] })
  })

  it('steps: calls with arguments that hold parentheses, quotes and arrows; properties; an index', () => {
    expect(
      chainOf(
        "User::where('name', 'like', '%)%')->with(['posts' => fn ($q) => $q->latest()])->first()->posts[0]->"
      )
    ).toEqual({
      base: {
        kind: 'static',
        class: 'User',
        name: 'where',
        call: true,
        args: "'name', 'like', '%)%'"
      },
      steps: [
        { kind: 'call', name: 'with', args: "['posts' => fn ($q) => $q->latest()]" },
        { kind: 'call', name: 'first', args: '' },
        { kind: 'prop', name: 'posts' },
        { kind: 'index' }
      ]
    })
  })

  it('a chain over several lines, with comments between', () => {
    expect(chainOf('User::query()\n    // only the active ones\n    ->active()\n    ->')).toEqual({
      base: { kind: 'static', class: 'User', name: 'query', call: true, args: '' },
      steps: [{ kind: 'call', name: 'active', args: '' }]
    })
  })

  it('stops at the start of the expression: an assignment, a return, an argument list', () => {
    expect(chainOf('$total = $invoice->lines()->')).toEqual({
      base: { kind: 'var', name: 'invoice' },
      steps: [{ kind: 'call', name: 'lines', args: '' }]
    })
    expect(chainOf('return collect([1, 2])->')).toEqual({
      base: { kind: 'func', name: 'collect', args: '[1, 2]' },
      steps: []
    })
    expect(chainOf('dump($user->posts()->')).toEqual({
      base: { kind: 'var', name: 'user' },
      steps: [{ kind: 'call', name: 'posts', args: '' }]
    })
  })

  it('a property chain of an unresolvable shape gives no chain, never a wrong one', () => {
    expect(chainOf('($a ?? $b)->')).toEqual({
      base: { kind: 'paren', inner: '$a ?? $b' },
      steps: []
    })
    expect(chainOf('->')).toBeNull()
  })
})

describe('parseChain', () => {
  it('parses a right-hand side on its own', () => {
    expect(parseChain('Invoice::find(1)')).toEqual({
      base: { kind: 'static', class: 'Invoice', name: 'find', call: true, args: '1' },
      steps: []
    })
    expect(parseChain('app(PaymentManager::class)->driver()')).toEqual({
      base: { kind: 'func', name: 'app', args: 'PaymentManager::class' },
      steps: [{ kind: 'call', name: 'driver', args: '' }]
    })
    expect(parseChain('1 + 2')).toBeNull()
  })
})
