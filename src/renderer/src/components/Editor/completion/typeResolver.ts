// The type of the expression before `->` or `::`, step by step:
//   Invoice::where(…)->first()->customer->   →  static Invoice → builder of Invoice → Invoice → User
// Eloquent and collections follow Laravel's rules by method name (their docblocks speak in
// templates); every other class follows the return types main reads (docblock @return where it
// says more, else the native type). Unknown is null, never a guess.

import type { ClassMembers, MethodInfo, ModelPropertyInfo } from '@shared/types'
import {
  parseAccess,
  parseChain,
  tokenize,
  matchBrackets,
  type Access,
  type Base,
  type Chain,
  type Step,
  type Token
} from './exprParser'

export type PhpType =
  | { kind: 'class'; name: string }
  | { kind: 'model'; name: string }
  | { kind: 'builder'; model: string | null; cls: string }
  | { kind: 'collection'; cls: string; item: PhpType | null }
  | { kind: 'static'; name: string }
  // User::factory(): create() and make() are the model, or a collection when `many`
  | { kind: 'factory'; model: string; cls: string; many: boolean }

export interface Oracle {
  members(cls: string): Promise<ClassMembers | null>
  modelProperties(cls: string): Promise<ModelPropertyInfo[]>
  /** A name as written (short, \Leading, App\Full) to a class the project knows */
  resolveClass(name: string): string | null
  /** For a facade class, the class it resolves to; undefined when it is not a facade */
  facadeAccessor(fqcn: string): string | null | undefined
  functionReturn(name: string): string | null
  /** The model auth uses (App\Models\User), for Authenticatable */
  userModel(): string | null
}

const MODEL = 'Illuminate\\Database\\Eloquent\\Model'
const EB = 'Illuminate\\Database\\Eloquent\\Builder'
const QB = 'Illuminate\\Database\\Query\\Builder'
const RELATION = 'Illuminate\\Database\\Eloquent\\Relations\\Relation'
const EC = 'Illuminate\\Database\\Eloquent\\Collection'
const SC = 'Illuminate\\Support\\Collection'
const ENUMERABLE = 'Illuminate\\Support\\Enumerable'
const PAGINATOR = 'Illuminate\\Pagination\\LengthAwarePaginator'
const PAGINATORS = [
  'Illuminate\\Pagination\\AbstractPaginator',
  'Illuminate\\Pagination\\AbstractCursorPaginator',
  'Illuminate\\Contracts\\Pagination\\Paginator'
]
const CARBON = 'Illuminate\\Support\\Carbon'
const AUTHENTICATABLE = 'Illuminate\\Contracts\\Auth\\Authenticatable'

const MAX_STEPS = 12
const MAX_VAR_DEPTH = 4

// ── Eloquent by name ──
const TO_MODEL = new Set([
  'first',
  'firstOrFail',
  'firstOr',
  'sole',
  'find',
  'findOrFail',
  'findOr',
  'findOrNew',
  'firstWhere',
  'firstOrNew',
  'firstOrCreate',
  'createOrFirst',
  'updateOrCreate',
  'create',
  'forceCreate',
  'forceCreateQuietly',
  'createQuietly',
  'make',
  'newModelInstance',
  'sole'
])
const TO_COLLECTION = new Set([
  'get',
  'all',
  'findMany',
  'cursor',
  'lazy',
  'lazyById',
  'lazyByIdDesc',
  'hydrate',
  'fromQuery',
  'createMany',
  'saveMany'
])
const TO_NOTHING = new Set([
  'count',
  'sum',
  'avg',
  'average',
  'min',
  'max',
  'exists',
  'doesntExist',
  'value',
  'rawValue',
  'soleValue',
  'toSql',
  'toRawSql',
  'delete',
  'forceDelete',
  'update',
  'insert',
  'insertGetId',
  'insertOrIgnore',
  'upsert',
  'increment',
  'decrement',
  'destroy',
  'truncate',
  'chunk',
  'chunkById',
  'each',
  'dd',
  'dump',
  'implode',
  'save',
  'push',
  'attach',
  'detach',
  'sync',
  'toggle'
])
const TO_PAGINATOR = new Set(['paginate', 'simplePaginate', 'cursorPaginate', 'fastPaginate'])
const KEEPS_MODEL = new Set([
  'fresh',
  'refresh',
  'replicate',
  'replicateQuietly',
  'load',
  'loadMissing',
  'loadCount',
  'loadSum',
  'loadMax',
  'loadMin',
  'loadAvg',
  'loadExists',
  'loadMorph',
  'fill',
  'forceFill',
  'setRelation',
  'setRelations',
  'makeHidden',
  'makeVisible',
  'append',
  'setAppends',
  'withoutRelations',
  'unsetRelation',
  'touch'
])
const SINGLE_RELATIONS = new Set(['belongsTo', 'hasOne', 'morphOne', 'morphTo', 'hasOneThrough'])
const DATE_CASTS = /^(immutable_)?(date|datetime|timestamp)(:.*)?$|^custom_datetime/
const DATE_COLUMNS = new Set(['created_at', 'updated_at', 'deleted_at', 'email_verified_at'])

// ── Collections by name ──
const TO_ITEM = new Set([
  'first',
  'last',
  'firstWhere',
  'sole',
  'find',
  'pop',
  'shift',
  'get',
  'pull',
  'firstOrFail',
  'random',
  'before',
  'after',
  'reduce'
])
const FORGETS_ITEM = new Set([
  'map',
  'mapWithKeys',
  'flatMap',
  'pluck',
  'keys',
  'mapToGroups',
  'mapToDictionary',
  'collapse',
  'flatten',
  'countBy',
  'zip',
  'combine',
  'crossJoin',
  'mapSpread',
  'mapInto',
  'toBase',
  'modelKeys'
])
const NESTS = new Set([
  'groupBy',
  'chunk',
  'split',
  'splitIn',
  'partition',
  'chunkWhile',
  'sliding'
])
const COLLECTION_NOTHING = new Set([
  'count',
  'sum',
  'avg',
  'average',
  'min',
  'max',
  'median',
  'mode',
  'isEmpty',
  'isNotEmpty',
  'contains',
  'has',
  'toArray',
  'toJson',
  'all',
  'implode',
  'join',
  'search',
  'every',
  'some',
  'doesntContain',
  'containsStrict',
  'dd',
  'dump'
])

// ── Helpers ──
const HELPERS: Record<string, string | 'collection'> = {
  now: CARBON,
  today: CARBON,
  collect: 'collection',
  str: 'Illuminate\\Support\\Stringable',
  request: 'Illuminate\\Http\\Request',
  app: 'Illuminate\\Foundation\\Application',
  auth: 'Illuminate\\Auth\\AuthManager',
  cache: 'Illuminate\\Cache\\CacheManager',
  config: 'Illuminate\\Config\\Repository',
  session: 'Illuminate\\Session\\SessionManager',
  logger: 'Illuminate\\Log\\LogManager',
  response: 'Illuminate\\Contracts\\Routing\\ResponseFactory',
  redirect: 'Illuminate\\Routing\\Redirector',
  url: 'Illuminate\\Routing\\UrlGenerator',
  fake: 'Faker\\Generator',
  cookie: 'Illuminate\\Cookie\\CookieJar',
  event: 'Illuminate\\Events\\Dispatcher'
}
// a helper that returns a value when it is given one (config('a') is the value, not the repository)
const ONLY_WITHOUT_ARGS = new Set([
  'request',
  'cache',
  'config',
  'session',
  'logger',
  'response',
  'redirect',
  'url',
  'cookie',
  'auth',
  'app',
  'str'
])

interface Ctx {
  oracle: Oracle
  text: string
  tokens: Token[]
  uses: Map<string, string>
  depth: number
}

/** The access at the end of `text` and the type of what it is on */
export async function resolveAccess(
  text: string,
  oracle: Oracle,
  // where the code starts: inside a string, "{$user->" is code from its `$`
  from = 0
): Promise<{ access: Access; type: PhpType | null } | null> {
  const found = parseAccess(text.slice(from))
  if (!found) return null
  const access = { ...found, start: found.start + from }
  if (!access.chain) return { access, type: null }
  const before = text.slice(0, text.length - (/(\?->|->|::)\s*\w*$/.exec(text)?.[0].length ?? 0))
  const ctx: Ctx = {
    oracle,
    text: before,
    tokens: tokenize(before),
    uses: useStatements(before),
    depth: 0
  }
  // the chain's own variable is looked up in the code before the chain
  const type = await typeOfChain(access.chain, ctx, access.start)
  if (access.operator === '::') {
    return { access, type: type && type.kind === 'static' ? type : null }
  }
  // a plain array (an enum's cases()) has nothing after ->
  const isArray = type?.kind === 'collection' && type.cls === 'array'
  return { access, type: type && type.kind !== 'static' && !isArray ? type : null }
}

// ── chains ──

async function typeOfChain(chain: Chain, ctx: Ctx, at: number): Promise<PhpType | null> {
  if (chain.steps.length > MAX_STEPS) return null
  let type = await typeOfBase(chain.base, ctx, at)
  for (const step of chain.steps) {
    if (!type) return null
    type = await applyStep(type, step, ctx)
  }
  return type
}

async function typeOfBase(base: Base, ctx: Ctx, at: number): Promise<PhpType | null> {
  switch (base.kind) {
    case 'var':
      return typeOfVariable(base.name, ctx, at)
    case 'class': {
      const fq = resolveName(base.name, ctx)
      return fq ? { kind: 'static', name: fq } : null
    }
    case 'new': {
      const fq = resolveName(base.class, ctx)
      return fq ? instanceOf(fq, ctx) : null
    }
    case 'func':
      return typeOfHelper(base.name, base.args, ctx, at)
    case 'static': {
      const fq = resolveName(base.class, ctx)
      if (!fq) return null
      if (!base.call) return staticMember(fq, base.name, ctx)
      return staticCall(fq, base.name, base.args, ctx)
    }
    case 'paren': {
      const inner = parseChain(base.inner)
      return inner ? typeOfChain(inner, ctx, at) : null
    }
  }
}

async function applyStep(type: PhpType, step: Step, ctx: Ctx): Promise<PhpType | null> {
  switch (type.kind) {
    case 'model':
      if (step.kind === 'prop') return modelProperty(type.name, step.name, ctx)
      if (step.kind === 'call') return modelCall(type.name, step.name, ctx)
      return null
    case 'builder':
      return step.kind === 'call' ? builderCall(type, step.name, ctx) : null
    case 'collection':
      if (step.kind === 'index') return type.item
      return step.kind === 'call' ? collectionCall(type, step.name, ctx) : null
    case 'class':
      if (step.kind === 'call') return classCall(type.name, step.name, step.args, ctx)
      if (step.kind === 'prop') return classProperty(type.name, step.name, ctx)
      return null
    case 'static':
      return null
    case 'factory':
      return step.kind === 'call' ? factoryCall(type, step.name, step.args, ctx) : null
  }
}

// ── variables ──

async function typeOfVariable(name: string, ctx: Ctx, at: number): Promise<PhpType | null> {
  if (name === 'this' || ctx.depth >= MAX_VAR_DEPTH) return null
  const found = latestBinding(name, ctx, at)
  if (!found) return null
  const inner: Ctx = { ...ctx, depth: ctx.depth + 1 }
  switch (found.kind) {
    case 'assign': {
      const chain = parseChain(found.expr)
      return chain ? typeOfChain(chain, inner, found.at) : null
    }
    case 'foreach': {
      const chain = parseChain(found.expr)
      const over = chain ? await typeOfChain(chain, inner, found.at) : null
      return over && over.kind === 'collection' ? over.item : null
    }
    case 'typed':
      return typeFromDeclared(found.type, ctx)
    case 'callback':
      return typeOfCallbackParam(found, inner)
  }
}

const TYPE_KEYWORDS =
  /^(clone|new|print|echo|return|yield|throw|include|require|instanceof|and|or|xor|not|as|global|static|use)$/i

type Binding =
  | { kind: 'assign'; expr: string; at: number }
  | { kind: 'foreach'; expr: string; at: number }
  | { kind: 'typed'; type: string; at: number }
  | CallbackBinding

// An untyped closure parameter: its type comes from the call the closure is passed to
interface CallbackBinding {
  kind: 'callback'
  at: number
  /** The code up to and including the -> or :: before the call */
  receiver: string
  method: string
  argIndex: number
  paramIndex: number
  /**
   * The call's first argument as written (whereHas('lines', …)), or the array key
   * (with(['lines' => …])); for tap/with/optional, the first argument's code
   */
  relation: string | null
}

/** The last place before `at` that gives $name its value or its type */
function latestBinding(name: string, ctx: Ctx, at: number): Binding | null {
  const { tokens, text } = ctx
  const pairs = matchBrackets(tokens)
  const regions = closureRegions(tokens, pairs)
  let best: Binding | null = null
  const consider = (b: Binding) => {
    if (b.at < at && (!best || b.at > best.at)) best = b
  }
  tokens.forEach((tok, k) => {
    if (tok.t !== 'var' || tok.v !== name || tok.start >= at) return
    // inside a closure that has closed: its parameters and assignments are gone
    if (!visibleAt(k, regions)) return
    const next = tokens[k + 1]
    const prev = tokens[k - 1]
    // $x instanceof Type: inside the if that tests it
    if (
      next &&
      next.t === 'id' &&
      next.v.toLowerCase() === 'instanceof' &&
      tokens[k + 2]?.t === 'id'
    ) {
      if (narrowsHere(tokens, pairs, k))
        consider({ kind: 'typed', type: tokens[k + 2].v, at: tok.start })
      return
    }
    // an untyped parameter of a closure passed to a call still open at the cursor
    const callback = callbackBinding(tokens, pairs, k, text)
    if (callback) {
      consider(callback)
      return
    }
    // a typed parameter: (Type $name, ?Type $name = null, A|B $name, catch (E $name); a keyword
    // in that place (clone $u, print $u) is not a type
    const beforeType = tokens[k - 2]
    if (
      prev &&
      prev.t === 'id' &&
      !TYPE_KEYWORDS.test(prev.v) &&
      beforeType &&
      beforeType.t === 'op' &&
      ['(', ',', '|', '?'].includes(beforeType.v)
    ) {
      consider({ kind: 'typed', type: prev.v, at: tok.start })
      return
    }
    // $name = <expr>;
    if (next && next.t === 'op' && next.v === '=') {
      let end = k + 2
      let depth = 0
      while (end < tokens.length) {
        const t = tokens[end]
        if (t.t === 'op' && (t.v === '(' || t.v === '[' || t.v === '{')) depth++
        else if (t.t === 'op' && (t.v === ')' || t.v === ']' || t.v === '}')) {
          if (depth === 0) break
          depth--
        } else if (t.t === 'op' && (t.v === ';' || t.v === ',') && depth === 0) break
        end++
      }
      if (end > k + 2) {
        consider({
          kind: 'assign',
          expr: text.slice(tokens[k + 2].start, tokens[end - 1].end),
          at: tok.start
        })
      }
      return
    }
    // foreach (<expr> as $name) / as $key => $name
    let asTok = k - 1
    if (prev && prev.t === 'op' && prev.v === '=>' && tokens[k - 2]?.t === 'var') asTok = k - 3
    if (prev && prev.t === 'op' && prev.v === '&') asTok = k - 2
    const as = tokens[asTok]
    if (as && as.t === 'id' && as.v.toLowerCase() === 'as') {
      // the foreach ( that holds this `as`
      for (let o = asTok - 1; o >= 1; o--) {
        if (
          tokens[o].t === 'op' &&
          tokens[o].v === '(' &&
          pairs.get(o) !== undefined &&
          pairs.get(o)! > k
        ) {
          const kw = tokens[o - 1]
          if (kw && kw.t === 'id' && kw.v.toLowerCase() === 'foreach') {
            consider({
              kind: 'foreach',
              expr: text.slice(tokens[o + 1].start, tokens[asTok - 1].end),
              at: tok.start
            })
          }
          break
        }
      }
      return
    }
  })
  // /** @var Type $name */
  const re = new RegExp(`@var\\s+([^\\s*]+)\\s+\\$${name}\\b`, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) consider({ kind: 'typed', type: m[1], at: m.index })
  return best
}

// A closure's reach, in token indexes: `function (…) {…}` to its closing brace, `fn (…) => …` to
// where its body ends; end is Infinity while it is still open at the cursor
interface Region {
  start: number
  end: number
}

function closureRegions(tokens: Token[], pairs: Map<number, number>): Region[] {
  const regions: Region[] = []
  tokens.forEach((tok, j) => {
    if (tok.t !== 'id' || !/^(fn|function)$/i.test(tok.v)) return
    let p = j + 1
    while (p < tokens.length && p <= j + 3 && !(tokens[p].t === 'op' && tokens[p].v === '(')) p++
    if (!tokens[p] || tokens[p].v !== '(') return
    const pc = pairs.get(p)
    if (pc === undefined) return void regions.push({ start: j, end: Infinity })
    if (tok.v.toLowerCase() === 'function') {
      let b = pc + 1
      while (b < tokens.length && !(tokens[b].t === 'op' && tokens[b].v === '{')) {
        // use (…) and a return type sit between the parameters and the body
        if (tokens[b].t === 'op' && tokens[b].v === '(' && pairs.has(b)) b = pairs.get(b)!
        b++
      }
      regions.push({ start: j, end: b < tokens.length ? (pairs.get(b) ?? Infinity) : Infinity })
      return
    }
    // fn: the body runs to a comma or semicolon at its own depth, or a closer of what holds it
    let end = Infinity
    for (let i = pc + 1; i < tokens.length; i++) {
      const t = tokens[i]
      if (t.t !== 'op') continue
      if (t.v === '(' || t.v === '[' || t.v === '{') {
        const close = pairs.get(i)
        if (close === undefined) break
        i = close
      } else if (t.v === ')' || t.v === ']' || t.v === '}' || t.v === ',' || t.v === ';') {
        end = i
        break
      }
    }
    regions.push({ start: j, end })
  })
  return regions
}

/** A token is visible at the cursor unless a closure that holds it has closed */
function visibleAt(k: number, regions: Region[]): boolean {
  return regions.every((r) => !(r.start < k && k <= r.end) || r.end === Infinity)
}

/** `$x instanceof T` narrows $x inside the body of the if (or while) that tests it, not negated */
function narrowsHere(tokens: Token[], pairs: Map<number, number>, k: number): boolean {
  const prev = tokens[k - 1]
  if (prev?.t === 'op' && prev.v === '!') return false
  let o = -1
  for (let j = k - 1; j >= 0; j--) {
    const t = tokens[j]
    if (t.t !== 'op') continue
    if ((t.v === ')' || t.v === ']') && pairs.has(j)) {
      j = pairs.get(j)!
    } else if (t.v === '(') {
      if ((pairs.get(j) ?? Infinity) > k) {
        o = j
        break
      }
    }
  }
  if (o < 1) return false
  const kw = tokens[o - 1]
  if (!(kw.t === 'id' && /^(if|elseif|while)$/i.test(kw.v))) return false
  const close = pairs.get(o)
  if (close === undefined) return false
  const body = tokens[close + 1]
  if (body?.t === 'op' && body.v === '{') return !pairs.has(close + 1)
  // an if without braces: until its statement ends
  return !tokens.slice(close + 1).some((t) => t.t === 'op' && t.v === ';')
}

function callbackBinding(
  tokens: Token[],
  pairs: Map<number, number>,
  k: number,
  text: string
): CallbackBinding | null {
  const prev = tokens[k - 1]
  if (!prev || prev.t !== 'op' || !['(', ',', '&'].includes(prev.v)) return null
  // the parameter list holding $name, opened right after fn / function (use (…) is not one)
  let open = -1
  let commas = 0
  for (let j = k - 1; j >= 0; j--) {
    const t = tokens[j]
    if (t.t !== 'op') continue
    if (t.v === ')' || t.v === ']') {
      const o = pairs.get(j)
      if (o === undefined) return null
      j = o
    } else if (t.v === ',') commas++
    else if (t.v === '(') {
      open = j
      break
    }
  }
  if (open < 1) return null
  const kw = tokens[open - 1]
  if (!(kw.t === 'id' && /^(fn|function)$/i.test(kw.v))) return null
  const fnAt = open - 1
  // the call it is passed to: the nearest ( before fn that is still open at the cursor
  let argIndex = 0
  let relation: string | null = null
  let call = -1
  for (let j = fnAt - 1; j >= 0; j--) {
    const t = tokens[j]
    if (t.t === 'op' && (t.v === ')' || t.v === ']' || t.v === '}')) {
      const o = pairs.get(j)
      if (o === undefined) return null
      j = o
      continue
    }
    if (t.t === 'op' && t.v === ',') argIndex++
    if (t.t === 'op' && t.v === '=>' && tokens[j - 1]?.t === 'str' && relation === null) {
      relation = unquote(tokens[j - 1].v)
    }
    if (t.t === 'op' && t.v === '[' && !pairs.has(j)) {
      // with(['lines' => fn …]): an array argument still open; its commas are not the call's
      argIndex = 0
      continue
    }
    if (t.t === 'op' && t.v === '(') {
      if (pairs.has(j)) return null // closed before the cursor: the closure is over
      call = j
      break
    }
  }
  if (call < 1) return null
  const name = tokens[call - 1]
  const op = tokens[call - 2]
  // tap($x, fn ($y) => …), with(), optional(): a helper function, its first argument
  if (
    name.t === 'id' &&
    /^\\?(tap|with|optional)$/i.test(name.v) &&
    !(op && op.t === 'op' && ['->', '?->', '::'].includes(op.v))
  ) {
    const close = tokens.findIndex(
      (t, j) =>
        j > call && t.t === 'op' && t.v === ',' && depthBetween(tokens, pairs, call, j) === 0
    )
    if (close === -1 || close > fnAt) return null
    return {
      kind: 'callback',
      at: tokens[k].start,
      receiver: '',
      method: name.v.replace(/^\\/, '').toLowerCase(),
      argIndex,
      paramIndex: commas,
      relation: text.slice(tokens[call + 1].start, tokens[close - 1].end)
    }
  }
  if (call < 2) return null
  if (name.t !== 'id' || op.t !== 'op' || !['->', '?->', '::'].includes(op.v)) return null
  // the first argument, when it is a string: whereHas('lines', …)
  if (relation === null && tokens[call + 1]?.t === 'str' && call + 1 < fnAt)
    relation = unquote(tokens[call + 1].v)
  return {
    kind: 'callback',
    at: tokens[k].start,
    receiver: text.slice(0, op.end),
    method: name.v,
    argIndex,
    paramIndex: commas,
    relation
  }
}

const unquote = (s: string) => s.replace(/^['"]|['"]$/g, '')

/** How many brackets opened after `from` are still open at `to` */
function depthBetween(
  tokens: Token[],
  pairs: Map<number, number>,
  from: number,
  to: number
): number {
  let depth = 0
  for (let j = from + 1; j < to; j++) {
    const t = tokens[j]
    if (t.t === 'op' && (t.v === '(' || t.v === '[')) {
      const close = pairs.get(j)
      if (close !== undefined && close < to) j = close
      else depth++
    }
  }
  return depth
}

// What a closure's parameters are, by the method it is passed to
const COLLECTION_ITEM_CALLBACKS = new Set([
  'each',
  'map',
  'filter',
  'reject',
  'first',
  'last',
  'sortBy',
  'sortByDesc',
  'groupBy',
  'keyBy',
  'sum',
  'avg',
  'average',
  'max',
  'min',
  'contains',
  'every',
  'some',
  'partition',
  'flatMap',
  'mapWithKeys',
  'mapToGroups',
  'mapToDictionary',
  'unique',
  'search',
  'takeUntil',
  'takeWhile',
  'skipUntil',
  'skipWhile',
  'doesntContain',
  'sole',
  'firstOrFail',
  'countBy',
  'eachSpread',
  'mapSpread',
  'pluck',
  'sortBy',
  'where',
  'firstWhere',
  'containsStrict',
  'when',
  'unless'
])
const SAME_BUILDER_CALLBACKS = new Set([
  'where',
  'orWhere',
  'whereNot',
  'orWhereNot',
  'when',
  'unless',
  'tap',
  'whereNested',
  'having',
  'orHaving',
  'whereAny',
  'whereAll',
  'whereNone'
])
const RELATION_CALLBACKS = new Set([
  'whereHas',
  'orWhereHas',
  'whereDoesntHave',
  'orWhereDoesntHave',
  'withWhereHas',
  'has',
  'orHas',
  'doesntHave',
  'with',
  'withCount',
  'load',
  'loadMissing',
  'loadCount',
  'whereRelation'
])

async function typeOfCallbackParam(b: CallbackBinding, ctx: Ctx): Promise<PhpType | null> {
  if (b.receiver === '') {
    // tap/with/optional: the closure gets the first argument
    const chain =
      b.relation && b.paramIndex === 0 && b.argIndex === 1 ? parseChain(b.relation) : null
    return chain ? typeOfChain(chain, ctx, b.at) : null
  }
  const access = parseAccess(b.receiver)
  if (!access?.chain) return null
  let receiver = await typeOfChain(access.chain, ctx, access.start)
  if (!receiver) return null
  // Model::where(fn …): a new query of the model
  if (receiver.kind === 'static') {
    const members = await ctx.oracle.members(receiver.name)
    if (!members?.ancestors.includes(MODEL)) return null
    receiver = { kind: 'builder', model: receiver.name, cls: EB }
  }
  const m = b.method
  if (receiver.kind === 'collection') {
    if (m === 'when' || m === 'unless' || m === 'tap' || m === 'pipe')
      return b.paramIndex === 0 ? receiver : null
    if (m === 'reduce') return b.paramIndex === 1 ? receiver.item : null
    return COLLECTION_ITEM_CALLBACKS.has(m) && b.paramIndex === 0 ? receiver.item : null
  }
  if (receiver.kind === 'builder' || receiver.kind === 'model') {
    const model = receiver.kind === 'model' ? receiver.name : receiver.model
    if (b.paramIndex !== 0) return null
    if (RELATION_CALLBACKS.has(m) && model && b.relation) {
      // a nested relation (lines.items) is followed one model at a time
      let related: PhpType | null = { kind: 'model', name: model }
      for (const segment of b.relation.split('.')) {
        if (!related) return null
        const owner: string | null =
          related.kind === 'model'
            ? related.name
            : related.kind === 'builder'
              ? related.model
              : null
        related = owner ? await modelCall(owner, segment, ctx) : null
      }
      return related
    }
    if (receiver.kind === 'builder' && SAME_BUILDER_CALLBACKS.has(m)) return receiver
    if (receiver.kind === 'builder' && model) {
      if (/^chunk(ById(Desc)?)?$|^chunkMap$/.test(m)) {
        return { kind: 'collection', cls: EC, item: { kind: 'model', name: model } }
      }
      if (/^each(ById)?$|^lazy/.test(m)) return { kind: 'model', name: model }
    }
  }
  return null
}

// ── names ──

function useStatements(text: string): Map<string, string> {
  const map = new Map<string, string>()
  const re = /^\s*use\s+([\w\\]+)(?:\s*\\\{([^}]*)\}|\s+as\s+(\w+))?\s*;/gim
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const [, head, group, alias] = m
    if (group !== undefined) {
      const prefix = head.replace(/\\$/, '')
      for (const part of group.split(',')) {
        const p = /^\s*([\w\\]+)(?:\s+as\s+(\w+))?\s*$/.exec(part)
        if (!p) continue
        const full = `${prefix}\\${p[1]}`
        map.set(p[2] ?? p[1].split('\\').pop()!, full)
      }
    } else {
      map.set(alias ?? head.split('\\').pop()!, head)
    }
  }
  return map
}

function resolveName(name: string, ctx: Ctx): string | null {
  if (/^(static|self|parent)$/i.test(name)) return null
  const clean = name.replace(/^\\/, '')
  if (!name.startsWith('\\')) {
    const [first, ...rest] = clean.split('\\')
    const used = ctx.uses.get(first)
    if (used)
      return ctx.oracle.resolveClass([used, ...rest].join('\\')) ?? [used, ...rest].join('\\')
  }
  return ctx.oracle.resolveClass(clean)
}

async function ancestorsOf(fq: string, ctx: Ctx): Promise<string[]> {
  return (await ctx.oracle.members(fq))?.ancestors ?? []
}

/** An instance of a class: a model, a collection, a builder, or a class */
async function instanceOf(
  fq: string,
  ctx: Ctx,
  model: string | null = null,
  item: PhpType | null = null
): Promise<PhpType | null> {
  if (fq === AUTHENTICATABLE) {
    const user = ctx.oracle.userModel()
    return user ? { kind: 'model', name: user } : null
  }
  const ancestors = await ancestorsOf(fq, ctx)
  if (ancestors.includes(MODEL)) return { kind: 'model', name: fq }
  if (fq === EB || ancestors.includes(EB) || ancestors.includes(RELATION))
    return { kind: 'builder', model, cls: fq }
  // DB::table(): a builder too (tiered methods, not its internal public properties), of no model
  if (fq === QB || ancestors.includes(QB)) return { kind: 'builder', model: null, cls: fq }
  if (
    fq === SC ||
    fq === EC ||
    ancestors.includes(ENUMERABLE) ||
    PAGINATORS.some((p) => p === fq || ancestors.includes(p))
  ) {
    return { kind: 'collection', cls: fq, item }
  }
  return { kind: 'class', name: fq }
}

/** A declared type (a parameter, an @var) as written in the code */
async function typeFromDeclared(declared: string, ctx: Ctx): Promise<PhpType | null> {
  const first = declared
    .replace(/^\?/, '')
    .split('|')
    .map((p) => p.trim())
    .find(
      (p) =>
        !/^(null|mixed|void|array|string|int|float|bool|callable|iterable|object|false|true)$/i.test(
          p
        )
    )
  if (!first) return null
  const fq = resolveName(first.replace(/<.*$/, '').replace(/\[\]$/, ''), ctx)
  return fq ? instanceOf(fq, ctx) : null
}

/** A return type (from main: docblock or native) in the context of the type it was called on */
async function typeFromReturn(
  rt: string | null,
  current: PhpType,
  ctx: Ctx
): Promise<PhpType | null> {
  if (!rt) return null
  const parts = splitTop(rt, '|').map((p) => p.trim().replace(/^\?/, ''))
  const part = parts.find(
    (p) =>
      !/^(null|void|mixed|never|false|true|bool|int|float|string|array|iterable|callable|object|resource|array-key|class-string.*|list<.*|array<.*)$/i.test(
        p
      )
  )
  if (!part) return null
  const [base, args] = splitGeneric(part)
  const clean = base.replace(/^\\/, '')
  if (/^(\$this|static|self)$/.test(clean)) {
    if (current.kind === 'static') return instanceOf(current.name, ctx)
    return current
  }
  const model = modelOf(current)
  if (/^T[A-Z]\w*$/.test(clean) && !ctx.oracle.resolveClass(clean)) {
    // a template: TModel, TRelatedModel, TValue…
    if (/Model$/.test(clean) && model) return { kind: 'model', name: model }
    if (clean === 'TValue') {
      if (current.kind === 'collection') return current.item
      if (model) return { kind: 'model', name: model }
    }
    return null
  }
  const fq = clean.includes('\\') ? clean : ctx.oracle.resolveClass(clean)
  if (!fq) return null
  // a generic's last argument is the item (Collection<int, TModel>) or the model (Builder<static>)
  const last = args.length ? args[args.length - 1].trim() : null
  const inner = last ? await typeFromReturn(last, current, ctx) : null
  const innerModel = inner && inner.kind === 'model' ? inner.name : null
  return instanceOf(fq, ctx, innerModel ?? model, inner)
}

function modelOf(t: PhpType): string | null {
  if (t.kind === 'model') return t.name
  if (t.kind === 'builder') return t.model
  if (t.kind === 'static') return t.name
  if (t.kind === 'collection' && t.item?.kind === 'model') return t.item.name
  if (t.kind === 'factory') return t.model
  return null
}

function splitGeneric(t: string): [string, string[]] {
  const lt = t.indexOf('<')
  if (lt === -1 || !t.endsWith('>')) return [t, []]
  return [t.slice(0, lt), splitTop(t.slice(lt + 1, -1), ',')]
}

function splitTop(s: string, sep: string): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if ('<({['.includes(c)) depth++
    else if ('>)}]'.includes(c)) depth--
    else if (c === sep && depth === 0) {
      out.push(s.slice(from, i))
      from = i + 1
    }
  }
  out.push(s.slice(from))
  return out
}

async function methodOf(cls: string, name: string, ctx: Ctx): Promise<MethodInfo | null> {
  const members = await ctx.oracle.members(cls)
  return members?.methods.find((m) => m.name === name) ?? null
}

// ── helpers and statics ──

const CLASS_ARG = /^\s*\\?([\w\\]+)::class\s*(?:,|$)/

async function typeOfHelper(
  name: string,
  args: string,
  ctx: Ctx,
  at: number
): Promise<PhpType | null> {
  const lower = name.replace(/^\\/, '')
  if ((lower === 'app' || lower === 'resolve') && CLASS_ARG.test(args)) {
    const fq = resolveName(CLASS_ARG.exec(args)![1], ctx)
    return fq ? instanceOf(fq, ctx) : null
  }
  if (lower === 'tap' || lower === 'optional' || lower === 'with') {
    const first = splitTop(args, ',')[0]
    const chain = first ? parseChain(first) : null
    return chain ? typeOfChain(chain, ctx, at) : null
  }
  const helper = HELPERS[lower]
  if (helper) {
    if (ONLY_WITHOUT_ARGS.has(lower) && args.trim() !== '' && lower !== 'str') return null
    if (lower === 'str' && args.trim() === '') return null
    return helper === 'collection'
      ? { kind: 'collection', cls: SC, item: null }
      : { kind: 'class', name: helper }
  }
  const rt = ctx.oracle.functionReturn(lower)
  return rt ? typeFromDeclared(rt, ctx) : null
}

async function staticMember(fq: string, name: string, ctx: Ctx): Promise<PhpType | null> {
  const members = await ctx.oracle.members(fq)
  const constant = members?.constants.find((c) => c.name === name)
  if (constant?.kind === 'case') return { kind: 'class', name: fq }
  return null
}

async function staticCall(
  fq: string,
  name: string,
  args: string,
  ctx: Ctx
): Promise<PhpType | null> {
  const members = await ctx.oracle.members(fq)
  if (members?.ancestors.includes(MODEL)) return modelStatic(fq, name, ctx, args)
  // an enum's cases(): a plain array of the enum (foreach gives a case; -> gives nothing)
  if (name === 'cases' && members?.ancestors.includes('UnitEnum')) {
    return { kind: 'collection', cls: 'array', item: { kind: 'class', name: fq } }
  }
  const own = members?.methods.find((m) => m.name === name)
  const accessor = ctx.oracle.facadeAccessor(fq)
  if (own && (own.isStatic || accessor === undefined)) {
    return typeFromReturn(own.returnType, { kind: 'static', name: fq }, ctx)
  }
  if (accessor) {
    const target = await instanceOf(accessor, ctx)
    return target ? applyStep(target, { kind: 'call', name, args }, ctx) : null
  }
  return null
}

// ── Eloquent ──

async function isScope(model: string, name: string, ctx: Ctx): Promise<boolean> {
  const m = await methodOf(model, name, ctx)
  return !!m && isScopeMethod(m)
}

/** A scope as main lists it: static, returning the Eloquent builder, from the model or a trait it uses (not Laravel's own) */
export function isScopeMethod(m: MethodInfo): boolean {
  return (
    m.isStatic &&
    (m.returnType ?? '').replace(/^\\/, '') === EB &&
    !!m.declaringClass &&
    !m.declaringClass.startsWith('Illuminate\\')
  )
}

function byName(name: string, model: string): PhpType | null | undefined {
  if (TO_MODEL.has(name)) return { kind: 'model', name: model }
  if (TO_COLLECTION.has(name))
    return { kind: 'collection', cls: EC, item: { kind: 'model', name: model } }
  if (TO_PAGINATOR.has(name))
    return { kind: 'collection', cls: PAGINATOR, item: { kind: 'model', name: model } }
  if (name === 'pluck') return { kind: 'collection', cls: SC, item: null }
  if (TO_NOTHING.has(name)) return null
  return undefined
}

async function modelStatic(
  model: string,
  name: string,
  ctx: Ctx,
  args = ''
): Promise<PhpType | null> {
  if (name === 'factory') {
    const cls = factoryOf(model, ctx)
    return cls ? { kind: 'factory', model, cls, many: /^\s*\d/.test(args) } : null
  }
  const known = byName(name, model)
  if (known !== undefined) return known
  if (await isScope(model, name, ctx)) return { kind: 'builder', model, cls: EB }
  const own = await methodOf(model, name, ctx)
  if (own && own.isStatic)
    return typeFromReturn(own.returnType, { kind: 'model', name: model }, ctx)
  // forwarded to a new query
  return builderCall({ kind: 'builder', model, cls: EB }, name, ctx)
}

async function builderCall(
  b: { kind: 'builder'; model: string | null; cls: string },
  name: string,
  ctx: Ctx
): Promise<PhpType | null> {
  if (b.model) {
    const known = byName(name, b.model)
    if (known !== undefined) return known
    if (await isScope(b.model, name, ctx)) return b
  }
  const m =
    (await methodOf(b.cls, name, ctx)) ?? (b.cls !== EB ? await methodOf(EB, name, ctx) : null)
  if (!m) return null
  return typeFromReturn(m.returnType, b, ctx)
}

async function modelProperty(model: string, name: string, ctx: Ctx): Promise<PhpType | null> {
  const props = await ctx.oracle.modelProperties(model)
  const prop = props.find((p) => p.name === name)
  if (prop?.type === 'relationship') {
    const related = relatedModel(prop, model, ctx)
    if (!related) return null
    if (SINGLE_RELATIONS.has(prop.relationshipType ?? '')) return { kind: 'model', name: related }
    return { kind: 'collection', cls: EC, item: { kind: 'model', name: related } }
  }
  if (prop?.type === 'attribute') {
    const cast = prop.dataType ?? ''
    if (DATE_CASTS.test(cast) || ((cast === '' || cast === 'mixed') && DATE_COLUMNS.has(name))) {
      return { kind: 'class', name: CARBON }
    }
    if (cast === 'collection') return { kind: 'collection', cls: SC, item: null }
    if (cast.includes('\\')) {
      // an enum or class cast (App\\Enums\\Status), or an @property type (\\Carbon\\Carbon|null)
      return typeFromDeclared(cast.split(':')[0], ctx)
    }
    return null
  }
  if (!prop && DATE_COLUMNS.has(name)) return { kind: 'class', name: CARBON }
  if (prop) return null
  return classProperty(model, name, ctx)
}

function relatedModel(prop: ModelPropertyInfo, model: string, ctx: Ctx): string | null {
  if (!prop.relatedModel) return null
  const ns = model.split('\\').slice(0, -1).join('\\')
  return (
    resolveName(prop.relatedModel, ctx) ??
    (prop.relatedModel.includes('\\')
      ? null
      : ctx.oracle.resolveClass(`${ns}\\${prop.relatedModel}`))
  )
}

async function modelCall(model: string, name: string, ctx: Ctx): Promise<PhpType | null> {
  const props = await ctx.oracle.modelProperties(model)
  const relation = props.find((p) => p.name === name && p.type === 'relationship')
  if (relation) {
    const related = relatedModel(relation, model, ctx)
    const rel = await methodOf(model, name, ctx)
    const relClass =
      (rel?.returnType ?? '').replace(/^\\/, '') || relationClass(relation.relationshipType)
    return { kind: 'builder', model: related, cls: relClass }
  }
  if (KEEPS_MODEL.has(name)) return { kind: 'model', name: model }
  const m = await methodOf(model, name, ctx)
  if (!m) return null
  return typeFromReturn(m.returnType, { kind: 'model', name: model }, ctx)
}

function relationClass(type: string | undefined): string {
  if (!type) return EB
  return `Illuminate\\Database\\Eloquent\\Relations\\${type[0].toUpperCase()}${type.slice(1)}`
}

/** Laravel's convention: App\\Models\\User → Database\\Factories\\UserFactory */
function factoryOf(model: string, ctx: Ctx): string | null {
  const short = model.split('\\').pop()!
  const sub = model.replace(/^App\\Models\\/, '').replace(/\\?[^\\]+$/, '')
  return (
    ctx.oracle.resolveClass(`Database\\Factories\\${sub ? sub + '\\' : ''}${short}Factory`) ??
    ctx.oracle.resolveClass(`${short}Factory`)
  )
}

const FACTORY_ONE = new Set(['create', 'make', 'createQuietly', 'makeQuietly'])
const FACTORY_SINGLE = new Set(['createOne', 'makeOne', 'createOneQuietly'])
const FACTORY_MANY = new Set(['createMany', 'makeMany', 'createManyQuietly'])
const FACTORY_SAME = new Set([
  'state',
  'has',
  'hasAttached',
  'for',
  'sequence',
  'afterCreating',
  'afterMaking',
  'recycle',
  'trashed',
  'connection',
  'set',
  'forEachSequence',
  'crossJoinSequence',
  'withoutParents'
])

async function factoryCall(
  f: { kind: 'factory'; model: string; cls: string; many: boolean },
  name: string,
  args: string,
  ctx: Ctx
): Promise<PhpType | null> {
  const model: PhpType = { kind: 'model', name: f.model }
  const many: PhpType = { kind: 'collection', cls: EC, item: model }
  if (FACTORY_SINGLE.has(name)) return model
  if (FACTORY_MANY.has(name)) return many
  if (FACTORY_ONE.has(name)) return f.many ? many : model
  if (name === 'count' || name === 'times') return { ...f, many: !/^\s*1\s*$/.test(args) }
  if (FACTORY_SAME.has(name)) return f
  const m = await methodOf(f.cls, name, ctx)
  if (!m) return null
  // a state method (unverified()) returns static: the same factory
  if (/^(\\?static|\$this|self)$/.test((m.returnType ?? '').trim())) return f
  return typeFromReturn(m.returnType, { kind: 'class', name: f.cls }, ctx)
}

// ── collections and plain classes ──

async function collectionCall(
  c: { kind: 'collection'; cls: string; item: PhpType | null },
  name: string,
  ctx: Ctx
): Promise<PhpType | null> {
  if (TO_ITEM.has(name)) return c.item
  if (COLLECTION_NOTHING.has(name)) return null
  if (FORGETS_ITEM.has(name)) return { kind: 'collection', cls: SC, item: null }
  if (NESTS.has(name)) return { kind: 'collection', cls: c.cls, item: c }
  if (c.item?.kind === 'model' && (name === 'load' || name === 'loadMissing' || name === 'fresh'))
    return c
  const m = await methodOf(c.cls, name, ctx)
  if (!m) return null
  return typeFromReturn(m.returnType, c, ctx)
}

async function classCall(
  cls: string,
  name: string,
  args: string,
  ctx: Ctx
): Promise<PhpType | null> {
  // the container: app()->make(X::class)
  if (
    /^(make|get|makeWith|build)$/.test(name) &&
    CLASS_ARG.test(args) &&
    /Application$|Container$/.test(cls)
  ) {
    const fq = resolveName(CLASS_ARG.exec(args)![1], ctx)
    return fq ? instanceOf(fq, ctx) : null
  }
  // the signed-in user: request()->user(), auth()->user(), a guard's user()
  if (name === 'user' && /Request$|AuthManager$|Guard$/.test(cls)) {
    const user = ctx.oracle.userModel()
    return user ? { kind: 'model', name: user } : null
  }
  const m = await methodOf(cls, name, ctx)
  if (!m) return null
  return typeFromReturn(m.returnType, { kind: 'class', name: cls }, ctx)
}

async function classProperty(cls: string, name: string, ctx: Ctx): Promise<PhpType | null> {
  const members = await ctx.oracle.members(cls)
  const prop = members?.properties.find((p) => p.name === name)
  return prop?.type ? typeFromDeclared(prop.type, ctx) : null
}
