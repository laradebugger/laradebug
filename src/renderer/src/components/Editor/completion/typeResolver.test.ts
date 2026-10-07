import { describe, it, expect } from 'vitest'
import { resolveAccess, type Oracle, type PhpType } from './typeResolver'
import type { ClassMembers, MethodInfo, ModelPropertyInfo } from '@shared/types'

// A fake project shaped like what main returns for the scratch Laravel app
const MODEL = 'Illuminate\\Database\\Eloquent\\Model'
const EB = 'Illuminate\\Database\\Eloquent\\Builder'
const QB = 'Illuminate\\Database\\Query\\Builder'
const EC = 'Illuminate\\Database\\Eloquent\\Collection'
const SC = 'Illuminate\\Support\\Collection'
const ENUMERABLE = 'Illuminate\\Support\\Enumerable'
const RELATION = 'Illuminate\\Database\\Eloquent\\Relations\\Relation'
const HAS_MANY = 'Illuminate\\Database\\Eloquent\\Relations\\HasMany'
const BELONGS_TO = 'Illuminate\\Database\\Eloquent\\Relations\\BelongsTo'
const CARBON = 'Illuminate\\Support\\Carbon'

const m = (
  name: string,
  returnType: string | null,
  isStatic = false,
  declaringClass?: string
): MethodInfo => ({
  name,
  parameters: [],
  returnType,
  visibility: 'public',
  isStatic,
  declaringClass
})
const cls = (
  methods: MethodInfo[],
  ancestors: string[] = [],
  extra: Partial<ClassMembers> = {}
): ClassMembers => ({ methods, properties: [], constants: [], ancestors, ...extra })

const modelMembers = (name: string, more: MethodInfo[] = []) =>
  cls(
    [
      m('all', '\\Illuminate\\Database\\Eloquent\\Collection<int, static>', true, MODEL),
      m('query', '\\Illuminate\\Database\\Eloquent\\Builder<static>', true, MODEL),
      m('fresh', 'static|null', false, MODEL),
      m('save', 'bool', false, MODEL),
      ...more
    ],
    [MODEL]
  )

const MEMBERS: Record<string, ClassMembers> = {
  'App\\Models\\User': modelMembers('User'),
  'App\\Models\\Deployment': modelMembers('Deployment'),
  'App\\Models\\Invoice': modelMembers('Invoice', [
    m('active', EB, true, 'App\\Models\\Invoice'),
    m('customer', BELONGS_TO, false, 'App\\Models\\Invoice'),
    m('lines', HAS_MANY, false, 'App\\Models\\Invoice'),
    m('label', 'string', false, 'App\\Models\\Invoice')
  ]),
  [EB]: cls([
    m('where', '$this'),
    m('with', '$this'),
    m('latest', '$this', false, QB),
    m('get', '\\Illuminate\\Database\\Eloquent\\Collection<int, TModel>'),
    m('first', 'TValue|null'),
    m('toBase', '\\Illuminate\\Database\\Query\\Builder')
  ]),
  [HAS_MANY]: cls(
    [m('create', 'TRelatedModel'), m('where', '$this'), m('first', 'TValue|null')],
    [RELATION]
  ),
  [BELONGS_TO]: cls([m('associate', 'TDeclaringModel')], [RELATION]),
  [QB]: cls([m('where', '$this'), m('get', '\\Illuminate\\Support\\Collection<int, \\stdClass>')]),
  [EC]: cls(
    [m('filter', 'static'), m('map', 'static<TKey, TMapValue>'), m('load', '$this')],
    [SC, ENUMERABLE]
  ),
  [SC]: cls([m('filter', 'static'), m('map', 'static<TKey, TMapValue>')], [ENUMERABLE]),
  [CARBON]: cls(
    [m('addDays', '$this'), m('format', 'string'), m('copy', 'static')],
    ['Carbon\\Carbon']
  ),
  'Illuminate\\Support\\Stringable': cls([m('upper', 'static')]),
  'Illuminate\\Support\\Str': cls([m('of', 'Illuminate\\Support\\Stringable', true)]),
  'Illuminate\\Support\\Facades\\Http': cls([
    m('withToken', '\\Illuminate\\Http\\Client\\PendingRequest', true)
  ]),
  'Illuminate\\Http\\Client\\PendingRequest': cls([
    m('get', '\\Illuminate\\Http\\Client\\Response|\\GuzzleHttp\\Promise\\PromiseInterface')
  ]),
  'Illuminate\\Http\\Client\\Response': cls([m('json', 'mixed')]),
  'Illuminate\\Support\\Facades\\DB': cls([
    m('table', '\\Illuminate\\Database\\Query\\Builder', true)
  ]),
  'App\\Facades\\Payments': cls([]),
  'App\\Services\\Payments\\StripeGateway': cls([
    m('charge', 'array'),
    m('client', 'App\\Services\\Payments\\StripeGateway')
  ]),
  'App\\Enums\\InvoiceStatus': cls(
    [m('from', 'static', true), m('label', 'string')],
    ['UnitEnum', 'BackedEnum'],
    {
      constants: [
        { name: 'Draft', kind: 'case', value: 'draft' },
        { name: 'DEFAULT', kind: 'constant', value: null }
      ]
    }
  ),
  'Illuminate\\Auth\\AuthManager': cls([
    m('user', '\\Illuminate\\Contracts\\Auth\\Authenticatable|null')
  ]),
  'Illuminate\\Http\\Request': cls([m('user', 'mixed'), m('input', 'mixed')]),
  'Illuminate\\Foundation\\Application': cls([m('make', 'mixed')]),
  'Illuminate\\Config\\Repository': cls([m('get', 'mixed')]),
  'Illuminate\\Database\\QueryException': cls([m('getSql', 'string')]),
  'Illuminate\\Pagination\\LengthAwarePaginator': cls(
    [m('total', 'int')],
    ['Illuminate\\Pagination\\AbstractPaginator']
  ),
  stdClass: cls([])
}

const PROPS: Record<string, ModelPropertyInfo[]> = {
  'App\\Models\\Invoice': [
    { name: 'paid_at', type: 'attribute', dataType: 'datetime' },
    { name: 'status', type: 'attribute', dataType: 'App\\Enums\\InvoiceStatus' },
    { name: 'meta', type: 'attribute', dataType: 'array' },
    { name: 'created_at', type: 'attribute', dataType: 'mixed' },
    { name: 'total_label', type: 'accessor' },
    { name: 'customer', type: 'relationship', relationshipType: 'belongsTo', relatedModel: 'User' },
    {
      name: 'lines',
      type: 'relationship',
      relationshipType: 'hasMany',
      relatedModel: 'Deployment'
    },
    { name: 'latestLine', type: 'relationship', relationshipType: 'hasOne', relatedModel: null }
  ] as ModelPropertyInfo[]
}

const SHORT: Record<string, string> = {
  User: 'App\\Models\\User',
  Invoice: 'App\\Models\\Invoice',
  Deployment: 'App\\Models\\Deployment',
  InvoiceStatus: 'App\\Enums\\InvoiceStatus',
  StripeGateway: 'App\\Services\\Payments\\StripeGateway',
  Http: 'Illuminate\\Support\\Facades\\Http',
  DB: 'Illuminate\\Support\\Facades\\DB',
  Payments: 'App\\Facades\\Payments',
  Str: 'Illuminate\\Support\\Str'
}

const oracle: Oracle = {
  members: async (c) => MEMBERS[c] ?? null,
  modelProperties: async (c) => PROPS[c] ?? [],
  resolveClass: (name) => {
    const n = name.replace(/^\\/, '')
    if (MEMBERS[n]) return n
    return SHORT[n] ?? null
  },
  facadeAccessor: (fq) =>
    ({
      'Illuminate\\Support\\Facades\\Http': 'Illuminate\\Http\\Client\\Factory',
      'Illuminate\\Support\\Facades\\DB': 'Illuminate\\Database\\DatabaseManager',
      'App\\Facades\\Payments': 'App\\Services\\Payments\\StripeGateway'
    })[fq],
  functionReturn: () => null,
  userModel: () => 'App\\Models\\User'
}

const typeAt = async (text: string): Promise<PhpType | null> =>
  (await resolveAccess(text, oracle))?.type ?? null
const model = (name: string): PhpType => ({ kind: 'model', name: `App\\Models\\${name}` })
const builder = (name: string, c = EB): PhpType => ({
  kind: 'builder',
  model: `App\\Models\\${name}`,
  cls: c
})
const collectionOf = (item: PhpType | null, c = EC): PhpType => ({
  kind: 'collection',
  cls: c,
  item
})
const klass = (name: string): PhpType => ({ kind: 'class', name })

describe('resolveAccess: helpers', () => {
  it('now(), today(), collect(), str(), request(), app(), config()', async () => {
    expect(await typeAt('now()->')).toEqual(klass(CARBON))
    expect(await typeAt('today()?->')).toEqual(klass(CARBON))
    expect(await typeAt('collect([1, 2])->')).toEqual(collectionOf(null, SC))
    expect(await typeAt("str('x')->")).toEqual(klass('Illuminate\\Support\\Stringable'))
    expect(await typeAt('request()->')).toEqual(klass('Illuminate\\Http\\Request'))
    expect(await typeAt('app()->')).toEqual(klass('Illuminate\\Foundation\\Application'))
    expect(await typeAt('config()->')).toEqual(klass('Illuminate\\Config\\Repository'))
  })

  it('app(X::class) and resolve(X::class) are X; a model class is a model', async () => {
    expect(await typeAt('resolve(StripeGateway::class)->')).toEqual(
      klass('App\\Services\\Payments\\StripeGateway')
    )
    expect(await typeAt('app(\\App\\Models\\Invoice::class)->')).toEqual(model('Invoice'))
    expect(await typeAt('app()->make(StripeGateway::class)->')).toEqual(
      klass('App\\Services\\Payments\\StripeGateway')
    )
  })

  it('the signed-in user: auth()->user(), request()->user()', async () => {
    expect(await typeAt('auth()->user()->')).toEqual(model('User'))
    expect(await typeAt('request()->user()->')).toEqual(model('User'))
  })

  it('Carbon keeps its type through $this, and stops at a string', async () => {
    expect(await typeAt('now()->addDays(3)->copy()->')).toEqual(klass(CARBON))
    expect(await typeAt("now()->format('Y')->")).toBeNull()
  })
})

describe('resolveAccess: Eloquent', () => {
  it('a model class before ::, statics that are builders, models, collections or nothing', async () => {
    expect(await typeAt('Invoice::')).toEqual({ kind: 'static', name: 'App\\Models\\Invoice' })
    expect(await typeAt('Invoice::query()->')).toEqual(builder('Invoice'))
    expect(await typeAt("Invoice::where('a', 1)->with('lines')->latest()->")).toEqual(
      builder('Invoice')
    )
    expect(await typeAt('Invoice::first()->')).toEqual(model('Invoice'))
    expect(await typeAt('Invoice::find(1)->')).toEqual(model('Invoice'))
    expect(await typeAt('Invoice::firstOrCreate([])->')).toEqual(model('Invoice'))
    expect(await typeAt('Invoice::all()->')).toEqual(collectionOf(model('Invoice')))
    expect(await typeAt("Invoice::where('a', 1)->get()->")).toEqual(collectionOf(model('Invoice')))
    expect(await typeAt('Invoice::count()->')).toBeNull()
    expect(await typeAt("Invoice::pluck('id')->")).toEqual(collectionOf(null, SC))
    expect(await typeAt('Invoice::paginate()->')).toEqual(
      collectionOf(model('Invoice'), 'Illuminate\\Pagination\\LengthAwarePaginator')
    )
  })

  it("a model's scopes are builders, statically and on a builder", async () => {
    expect(await typeAt('Invoice::active()->')).toEqual(builder('Invoice'))
    expect(await typeAt("Invoice::where('a', 1)->active()->first()->")).toEqual(model('Invoice'))
  })

  it("the builder's own return types: toBase() is the query builder", async () => {
    expect(await typeAt('Invoice::query()->toBase()->')).toEqual(klass(QB))
  })

  it('relations and attributes of an instance', async () => {
    const pre = '$invoice = Invoice::first();\n'
    expect(await typeAt(pre + '$invoice->customer->')).toEqual(model('User'))
    expect(await typeAt(pre + '$invoice->lines->')).toEqual(collectionOf(model('Deployment')))
    expect(await typeAt(pre + '$invoice->lines->first()->')).toEqual(model('Deployment'))
    expect(await typeAt(pre + '$invoice->lines()->')).toEqual(builder('Deployment', HAS_MANY))
    expect(await typeAt(pre + "$invoice->lines()->where('a', 1)->first()->")).toEqual(
      model('Deployment')
    )
    expect(await typeAt(pre + '$invoice->lines()->create([])->')).toEqual(model('Deployment'))
    expect(await typeAt(pre + '$invoice->paid_at->')).toEqual(klass(CARBON))
    expect(await typeAt(pre + '$invoice->created_at->')).toEqual(klass(CARBON))
    expect(await typeAt(pre + '$invoice->status->')).toEqual(klass('App\\Enums\\InvoiceStatus'))
    expect(await typeAt(pre + '$invoice->fresh()->')).toEqual(model('Invoice'))
    expect(await typeAt(pre + '$invoice->total_label->')).toBeNull()
    expect(await typeAt(pre + '$invoice->meta->')).toBeNull()
    expect(await typeAt(pre + '$invoice->latestLine->')).toBeNull()
  })
})

describe('resolveAccess: collections', () => {
  it('items through first(), an index, and methods that keep the collection; map() forgets the item', async () => {
    const pre = '$users = User::all();\n'
    expect(await typeAt(pre + '$users->')).toEqual(collectionOf(model('User')))
    expect(await typeAt(pre + '$users->first()->')).toEqual(model('User'))
    expect(await typeAt(pre + '$users[0]->')).toEqual(model('User'))
    expect(await typeAt(pre + '$users->filter(fn ($u) => $u->active)->last()->')).toEqual(
      model('User')
    )
    expect(await typeAt(pre + '$users->map(fn ($u) => $u->id)->first()->')).toBeNull()
    expect(await typeAt('collect([1])->first()->')).toBeNull()
  })
})

describe('resolveAccess: variables', () => {
  it('foreach, both forms, over a collection or a relation', async () => {
    expect(await typeAt('foreach (User::all() as $user) {\n  $user->')).toEqual(model('User'))
    expect(
      await typeAt(
        '$invoice = Invoice::find(1);\nforeach ($invoice->lines as $i => $line) {\n  $line->'
      )
    ).toEqual(model('Deployment'))
  })

  it('typed closure and catch parameters, and an @var docblock', async () => {
    expect(await typeAt('$f = fn (Invoice $i) => $i->')).toEqual(model('Invoice'))
    expect(await typeAt('function (?\\App\\Models\\User $u) { return $u->')).toEqual(model('User'))
    expect(await typeAt('try {} catch (\\Illuminate\\Database\\QueryException $e) { $e->')).toEqual(
      klass('Illuminate\\Database\\QueryException')
    )
    expect(await typeAt('/** @var \\App\\Models\\Invoice $x */\n$x->')).toEqual(model('Invoice'))
  })

  it('the last assignment counts; a reassignment that uses itself resolves; a loop ends', async () => {
    expect(await typeAt('$x = now();\n$x = Invoice::first();\n$x->')).toEqual(model('Invoice'))
    expect(await typeAt("$q = Invoice::query();\n$q = $q->where('a', 1);\n$q->")).toEqual(
      builder('Invoice')
    )
    expect(await typeAt('$a = $a->next();\n$a->')).toBeNull()
    expect(await typeAt('$nope->')).toBeNull()
  })

  it('a keyword before a variable is not its type: clone, throw, yield, print', async () => {
    expect(await typeAt('$u = User::first();\n$c = clone $u;\nreturn $u->')).toEqual(model('User'))
    expect(await typeAt('$u = User::first();\nprint $u;\n$u->')).toEqual(model('User'))
  })

  it("the base variable is the chain's own, not a same-named closure parameter inside it", async () => {
    expect(await typeAt('$u = User::all();\n$u->map(fn (Invoice $u) => $u)->')).toEqual(
      collectionOf(null, SC)
    )
    expect(
      await typeAt('$u = User::all();\n$u->filter(fn (Invoice $u) => true)->first()->')
    ).toEqual(model('User'))
  })

  it('use lines: an alias, a group use', async () => {
    expect(await typeAt('use App\\Models\\Invoice as Bill;\nBill::first()->')).toEqual(
      model('Invoice')
    )
    expect(await typeAt('use App\\Models\\{User, Invoice as Inv};\nInv::first()->')).toEqual(
      model('Invoice')
    )
  })
})

describe('resolveAccess: facades, enums, plain classes', () => {
  it("a facade's @method return types; without them, the accessor's methods", async () => {
    expect(await typeAt("Http::withToken('x')->")).toEqual(
      klass('Illuminate\\Http\\Client\\PendingRequest')
    )
    expect(await typeAt("Http::withToken('x')->get('https://x')->")).toEqual(
      klass('Illuminate\\Http\\Client\\Response')
    )
    expect(await typeAt("DB::table('users')->where('a', 1)->")).toEqual(klass(QB))
    expect(await typeAt("DB::table('users')->get()->first()->")).toEqual(klass('stdClass'))
    expect(await typeAt('Payments::client()->')).toEqual(
      klass('App\\Services\\Payments\\StripeGateway')
    )
    expect(await typeAt('Payments::charge(5)->')).toBeNull()
  })

  it("an enum's cases and static constructors are the enum", async () => {
    expect(await typeAt('InvoiceStatus::Draft->')).toEqual(klass('App\\Enums\\InvoiceStatus'))
    expect(await typeAt("InvoiceStatus::from('draft')->")).toEqual(
      klass('App\\Enums\\InvoiceStatus')
    )
    expect(await typeAt('InvoiceStatus::DEFAULT->')).toBeNull()
  })

  it("a static factory method on a plain class: Str::of('x')->upper()", async () => {
    expect(await typeAt("Str::of('x')->upper()->")).toEqual(
      klass('Illuminate\\Support\\Stringable')
    )
  })

  it('unknown is null, never a guess', async () => {
    expect(await typeAt('foo()->')).toBeNull()
    expect(await typeAt('($a ?? $b)->')).toBeNull()
    expect(await typeAt('static::')).toBeNull()
    expect(await typeAt('Nope::first()->')).toBeNull()
    // a long chain stops at the step limit without throwing
    expect(await typeAt('now()' + '->copy()'.repeat(40) + '->')).toBeNull()
  })
})
