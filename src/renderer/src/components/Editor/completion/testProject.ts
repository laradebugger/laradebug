// A fake project shaped like what main returns for the scratch Laravel app, shared by the
// completion tests
import type { ClassMembers, MethodInfo, ModelPropertyInfo } from '@shared/types'
import type { Oracle } from './typeResolver'

export const MODEL = 'Illuminate\\Database\\Eloquent\\Model'
export const EB = 'Illuminate\\Database\\Eloquent\\Builder'
export const QB = 'Illuminate\\Database\\Query\\Builder'
export const EC = 'Illuminate\\Database\\Eloquent\\Collection'
export const SC = 'Illuminate\\Support\\Collection'
export const ENUMERABLE = 'Illuminate\\Support\\Enumerable'
export const RELATION = 'Illuminate\\Database\\Eloquent\\Relations\\Relation'
export const HAS_MANY = 'Illuminate\\Database\\Eloquent\\Relations\\HasMany'
export const BELONGS_TO = 'Illuminate\\Database\\Eloquent\\Relations\\BelongsTo'
export const CARBON = 'Illuminate\\Support\\Carbon'

export const m = (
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
export const cls = (
  methods: MethodInfo[],
  ancestors: string[] = [],
  extra: Partial<ClassMembers> = {}
): ClassMembers => ({ methods, properties: [], constants: [], ancestors, ...extra })

export const modelMembers = (more: MethodInfo[] = []) =>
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

export const MEMBERS: Record<string, ClassMembers> = {
  'App\\Models\\User': modelMembers([
    m('factory', 'TFactory', true, 'Illuminate\\Database\\Eloquent\\Factories\\HasFactory')
  ]),
  'Database\\Factories\\UserFactory': cls(
    [
      m('definition', 'array'),
      m('unverified', 'static'),
      m('create', '\\Illuminate\\Database\\Eloquent\\Collection<int, TModel>|TModel')
    ],
    ['Illuminate\\Database\\Eloquent\\Factories\\Factory']
  ),
  'App\\Models\\Deployment': modelMembers(),
  'App\\Models\\Invoice': modelMembers([
    m('active', EB, true, 'App\\Models\\Invoice'),
    m('customer', BELONGS_TO, false, 'App\\Models\\Invoice'),
    m('lines', HAS_MANY, false, 'App\\Models\\Invoice'),
    m('label', 'string', false, 'App\\Models\\Invoice'),
    // a scope from a trait: main lists it with the trait as its declaring class
    m('published', EB, true, 'App\\Models\\Concerns\\Publishable')
  ]),
  [EB]: cls([
    m('lockForUpdate', '$this', false, QB),
    m('addNestedWhereQuery', '$this', false, QB),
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
  [QB]: cls(
    [m('where', '$this'), m('get', '\\Illuminate\\Support\\Collection<int, \\stdClass>')],
    [],
    {
      properties: [{ name: 'wheres', type: 'array', readOnly: false, isStatic: false }]
    }
  ),
  [EC]: cls(
    [
      m('filter', 'static'),
      m('map', 'static<TKey, TMapValue>'),
      m('load', '$this'),
      m('first', 'TValue|null'),
      m('chunkWhile', 'static'),
      m('offsetGet', 'mixed'),
      m('getIterator', 'ArrayIterator'),
      m('macro', 'void', true),
      m('make', 'static', true)
    ],
    [SC, ENUMERABLE]
  ),
  [SC]: cls([m('filter', 'static'), m('map', 'static<TKey, TMapValue>')], [ENUMERABLE]),
  'Carbon\\Carbon': cls([m('addDays', '$this')]),
  [CARBON]: cls(
    [
      m('addDays', '$this'),
      m('format', 'string'),
      m('copy', 'static'),
      m('now', 'static', true),
      m('__get', 'mixed')
    ],
    ['Carbon\\Carbon'],
    { properties: [{ name: 'year', type: 'int', readOnly: false, isStatic: false }] }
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

export const PROPS: Record<string, ModelPropertyInfo[]> = {
  'App\\Models\\Invoice': [
    { name: 'paid_at', type: 'attribute', dataType: 'datetime' },
    { name: 'status', type: 'attribute', dataType: 'App\\Enums\\InvoiceStatus' },
    { name: 'meta', type: 'attribute', dataType: 'array' },
    { name: 'sent_at', type: 'attribute', dataType: '\\Carbon\\Carbon|null' },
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

export const SHORT: Record<string, string> = {
  User: 'App\\Models\\User',
  Invoice: 'App\\Models\\Invoice',
  Deployment: 'App\\Models\\Deployment',
  InvoiceStatus: 'App\\Enums\\InvoiceStatus',
  StripeGateway: 'App\\Services\\Payments\\StripeGateway',
  Http: 'Illuminate\\Support\\Facades\\Http',
  DB: 'Illuminate\\Support\\Facades\\DB',
  Payments: 'App\\Facades\\Payments',
  Str: 'Illuminate\\Support\\Str',
  UserFactory: 'Database\\Factories\\UserFactory'
}

export const oracle: Oracle = {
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
