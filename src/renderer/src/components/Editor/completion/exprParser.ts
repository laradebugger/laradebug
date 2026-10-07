// The PHP expression before `->`, `?->` or `::`, as a base and steps:
//   User::where('a', 1)->with('posts')->first()->posts[0]->
//   base: static call User::where   steps: call with, call first, prop posts, index
// Read over several lines; strings and comments never count as code.

export type Base =
  | { kind: 'var'; name: string }
  | { kind: 'class'; name: string }
  | { kind: 'static'; class: string; name: string; call: boolean; args: string }
  | { kind: 'new'; class: string; args: string }
  | { kind: 'func'; name: string; args: string }
  | { kind: 'paren'; inner: string }

export type Step =
  | { kind: 'call'; name: string; args: string }
  | { kind: 'prop'; name: string }
  | { kind: 'index' }

export interface Chain {
  base: Base
  steps: Step[]
}

export interface Access {
  operator: '->' | '?->' | '::'
  partial: string
  chain: Chain | null
  /** Where the expression starts in the text (its variable is looked up before this) */
  start: number
}

export type TokenKind = 'var' | 'id' | 'str' | 'num' | 'op'
export interface Token {
  t: TokenKind
  v: string
  start: number
  end: number
}

const OPS = ['?->', '->', '::', '=>', '??', '==', '!=', '<=', '>=', '&&', '||']

/** Tokens of PHP code: variables, names (with backslashes), strings, numbers and operators */
export function tokenize(src: string): Token[] {
  const out: Token[] = []
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src[i]
    if (/\s/.test(c)) {
      i++
    } else if ((c === '/' && src[i + 1] === '/') || (c === '#' && src[i + 1] !== '[')) {
      const end = src.indexOf('\n', i)
      i = end === -1 ? n : end + 1
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2)
      i = end === -1 ? n : end + 2
    } else if (c === "'" || c === '"') {
      const start = i++
      while (i < n && src[i] !== c) i += src[i] === '\\' ? 2 : 1
      i = Math.min(n, i + 1)
      out.push({ t: 'str', v: src.slice(start, i), start, end: i })
    } else if (src.startsWith('<<<', i)) {
      const head = /^<<<[ \t]*(['"]?)(\w+)\1\r?\n/.exec(src.slice(i))
      if (!head) {
        out.push({ t: 'op', v: '<', start: i, end: i + 1 })
        i++
        continue
      }
      const close = new RegExp(`\\n[ \\t]*${head[2]}\\b`).exec(src.slice(i + head[0].length - 1))
      const end = close ? i + head[0].length - 1 + close.index + close[0].length : n
      out.push({ t: 'str', v: src.slice(i, end), start: i, end })
      i = end
    } else if (c === '$' && /[A-Za-z_]/.test(src[i + 1] ?? '')) {
      const m = /^\$\w+/.exec(src.slice(i))!
      out.push({ t: 'var', v: m[0].slice(1), start: i, end: i + m[0].length })
      i += m[0].length
    } else if (/[A-Za-z_\\]/.test(c)) {
      const m = /^\\?[A-Za-z_]\w*(?:\\[A-Za-z_]\w*)*/.exec(src.slice(i))
      if (!m) {
        out.push({ t: 'op', v: c, start: i, end: i + 1 })
        i++
        continue
      }
      out.push({ t: 'id', v: m[0], start: i, end: i + m[0].length })
      i += m[0].length
    } else if (/[0-9]/.test(c)) {
      const m = /^[0-9][0-9_.xXa-fA-F]*/.exec(src.slice(i))!
      out.push({ t: 'num', v: m[0], start: i, end: i + m[0].length })
      i += m[0].length
    } else {
      const op = OPS.find((o) => src.startsWith(o, i)) ?? c
      out.push({ t: 'op', v: op, start: i, end: i + op.length })
      i += op.length
    }
  }
  return out
}

/** For each `(`, `[` or `{` its closer and the other way round; unmatched brackets are left out */
export function matchBrackets(tokens: Token[]): Map<number, number> {
  const pairs = new Map<number, number>()
  const stack: number[] = []
  const OPEN: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
  tokens.forEach((tok, k) => {
    if (tok.t !== 'op') return
    if (tok.v === '(' || tok.v === '[' || tok.v === '{') stack.push(k)
    else if (tok.v in OPEN) {
      const want = OPEN[tok.v]
      // a closer with no opener of its kind on the stack is a stray: leave the stack alone
      if (!stack.some((o) => tokens[o].v === want)) return
      // drop openers left unclosed inside (a typo should not shift every pair before it)
      while (stack.length && tokens[stack[stack.length - 1]].v !== want) stack.pop()
      const open = stack.pop()
      if (open !== undefined) {
        pairs.set(open, k)
        pairs.set(k, open)
      }
    }
  })
  return pairs
}

const isOp = (tok: Token | undefined, ...v: string[]) =>
  !!tok && tok.t === 'op' && v.includes(tok.v)
const ACCESS = ['->', '?->', '::']

/** The code before the cursor ends in `->`, `?->` or `::` (and maybe part of a name) */
export function parseAccess(text: string): Access | null {
  const tail = /(\?->|->|::)\s*(\w*)$/.exec(text)
  if (!tail) return null
  const operator = tail[1] as Access['operator']
  const exprText = text.slice(0, tail.index)
  const tokens = tokenize(exprText)
  if (tokens.length === 0) return { operator, partial: tail[2], chain: null, start: tail.index }
  const pairs = matchBrackets(tokens)
  const start = expressionStart(tokens, pairs, tokens.length - 1)
  if (start === null) return { operator, partial: tail[2], chain: null, start: tail.index }
  const chain = parseTokens(tokens.slice(start), exprText)
  return { operator, partial: tail[2], chain, start: tokens[start].start }
}

/** A whole expression, as written on the right of `=` or inside `foreach (… as` */
export function parseChain(expr: string): Chain | null {
  const tokens = tokenize(expr)
  if (tokens.length === 0) return null
  return parseTokens(tokens, expr)
}

// Walks back from the last token of an expression to its first: over names, variables,
// balanced (…) and […], and the -> ?-> :: between them
function expressionStart(tokens: Token[], pairs: Map<number, number>, last: number): number | null {
  let k = last
  for (;;) {
    const tok = tokens[k]
    if (!tok) return null
    if (isOp(tok, ')', ']')) {
      const open = pairs.get(k)
      if (open === undefined) return null
      k = open
      const before = tokens[k - 1]
      if (tok.v === ')') {
        // a call: the name or variable called; else a parenthesised expression
        if (before && (before.t === 'id' || before.t === 'var') && !isKeyword(before.v)) k--
        if (isNew(tokens[k - 1])) k--
      } else if (
        before &&
        !isOp(before, ...ACCESS) &&
        (before.t === 'var' || before.t === 'id' || isOp(before, ')', ']'))
      ) {
        // an index: the expression it indexes comes before it
        k--
        continue
      }
    } else if (tok.t === 'var' || tok.t === 'id') {
      if (tok.t === 'id' && isKeyword(tok.v)) return k + 1 <= last ? k + 1 : null
    } else {
      return k + 1 <= last ? k + 1 : null
    }
    if (isOp(tokens[k - 1], ...ACCESS)) {
      k -= 2
      continue
    }
    return k
  }
}

const KEYWORDS = new Set([
  'return',
  'echo',
  'print',
  'new',
  'clone',
  'yield',
  'throw',
  'if',
  'else',
  'elseif',
  'while',
  'for',
  'foreach',
  'as',
  'fn',
  'function',
  'use',
  'match',
  'case',
  'default',
  'and',
  'or',
  'not',
  'instanceof',
  'include',
  'require'
])
const isKeyword = (v: string) => KEYWORDS.has(v.toLowerCase())
const isNew = (tok: Token | undefined) => !!tok && tok.t === 'id' && tok.v.toLowerCase() === 'new'

function parseTokens(tokens: Token[], src: string): Chain | null {
  const pairs = matchBrackets(tokens)
  let k = 0
  const inner = (open: number) => src.slice(tokens[open].end, tokens[pairs.get(open)!].start).trim()
  const argsAt = (open: number): string | null => (pairs.has(open) ? inner(open) : null)

  let base: Base
  const first = tokens[0]
  if (first.t === 'var') {
    base = { kind: 'var', name: first.v }
    k = 1
  } else if (isOp(first, '(')) {
    const close = pairs.get(0)
    if (close === undefined) return null
    const text = inner(0)
    const innerChain = parseChain(text)
    base =
      innerChain && innerChain.base.kind === 'new' && innerChain.steps.length === 0
        ? innerChain.base
        : { kind: 'paren', inner: text }
    k = close + 1
  } else if (isNew(first) && tokens[1]?.t === 'id') {
    const cls = tokens[1].v
    k = 2
    let args = ''
    if (isOp(tokens[2], '(')) {
      const a = argsAt(2)
      if (a === null) return null
      args = a
      k = pairs.get(2)! + 1
    }
    base = { kind: 'new', class: cls, args }
  } else if (first.t === 'id' && !isKeyword(first.v)) {
    if (isOp(tokens[1], '::') && tokens[2] && (tokens[2].t === 'id' || tokens[2].t === 'var')) {
      const member = tokens[2]
      if (isOp(tokens[3], '(')) {
        const a = argsAt(3)
        if (a === null) return null
        base = { kind: 'static', class: first.v, name: member.v, call: true, args: a }
        k = pairs.get(3)! + 1
      } else {
        base = { kind: 'static', class: first.v, name: member.v, call: false, args: '' }
        k = 3
      }
    } else if (isOp(tokens[1], '(')) {
      const a = argsAt(1)
      if (a === null) return null
      base = { kind: 'func', name: first.v, args: a }
      k = pairs.get(1)! + 1
    } else {
      base = { kind: 'class', name: first.v }
      k = 1
    }
  } else {
    return null
  }

  const steps: Step[] = []
  while (k < tokens.length) {
    const tok = tokens[k]
    if (
      isOp(tok, '->', '?->', '::') &&
      tokens[k + 1] &&
      (tokens[k + 1].t === 'id' || tokens[k + 1].t === 'var')
    ) {
      const name = tokens[k + 1].v
      if (isOp(tokens[k + 2], '(')) {
        const a = argsAt(k + 2)
        if (a === null) return null
        steps.push({ kind: 'call', name, args: a })
        k = pairs.get(k + 2)! + 1
      } else {
        steps.push({ kind: 'prop', name })
        k += 2
      }
    } else if (isOp(tok, '[') && pairs.has(k)) {
      steps.push({ kind: 'index' })
      k = pairs.get(k)! + 1
    } else {
      return null
    }
  }
  return { base, steps }
}
