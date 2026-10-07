// What `Model::` offers from the framework. A model inherits ~290 public methods from Model and
// forwards ~400 more to the query builders; most of them are plumbing nobody calls from Tinker.
//   common: offered as soon as `::` is typed (after the model's own methods and scopes)
//   more:   the rest of the builder, offered once two letters are typed
//   hidden: framework plumbing, never offered

export type EloquentTier = 'common' | 'more' | 'hidden'

const COMMON = new Set([
  // fetching
  'all',
  'query',
  'find',
  'findOrFail',
  'findMany',
  'findOr',
  'first',
  'firstOrFail',
  'firstOr',
  'firstWhere',
  'sole',
  'get',
  'value',
  'pluck',
  'exists',
  'doesntExist',
  // aggregates
  'count',
  'sum',
  'avg',
  'min',
  'max',
  // writing
  'create',
  'forceCreate',
  'firstOrCreate',
  'firstOrNew',
  'updateOrCreate',
  'insert',
  'upsert',
  'destroy',
  'make',
  // constraints and shape
  'with',
  'withCount',
  'has',
  'doesntHave',
  'select',
  'addSelect',
  'latest',
  'oldest',
  'orderBy',
  'orderByDesc',
  'inRandomOrder',
  'limit',
  'take',
  'skip',
  'groupBy',
  'distinct',
  'withTrashed',
  'onlyTrashed',
  'withoutGlobalScopes',
  'factory',
  // paging and walking
  'paginate',
  'simplePaginate',
  'cursorPaginate',
  'chunk',
  'chunkById',
  'each',
  'lazy',
  'cursor',
  // looking
  'toSql',
  'toRawSql',
  'dd',
  'dump',
  'ddRawSql',
  'dumpRawSql'
])

// where…, orWhere…, whereHas, withWhereHas: all of them are everyday
const COMMON_PREFIX = /^(where|orWhere)|^withWhereHas$/

const PLUMBING = new RegExp(
  [
    '^boot',
    '^initialize',
    '^clearBooted',
    '^resolve',
    '^unset',
    '^flush',
    '^cacheMutated',
    '^handle\\w*Using$',
    '^prevents?[A-Z]',
    '^is[A-Z]',
    '^should[A-Z]',
    '^(get|set)\\w*(Resolver|Dispatcher|Encrypter|Grammar|Processor|Connection|Model|Query)$',
    '^(set|get)All',
    '^add(?!Select$)',
    '^apply',
    '^call(Named)?Scope',
    '^(macro|mixin|hasMacro|hasGlobalMacro|flushMacros|getMacro|getGlobalMacro)$',
    '^(hasGlobalScope|getGlobalScope)$',
    '^(encryptUsing|currentEncrypter|guessResourceName)$',
    '^automaticallyEagerLoad',
    '^withoutTouching',
    '^withoutBroadcasting$',
    // model event registration belongs in a service provider
    '^(observe|retrieved|saving|saved|updating|updated|creating|created|replicating|deleting|deleted|restoring|restored|trashed|forceDeleting|forceDeleted|softDeleted)$'
  ].join('|')
)

export function eloquentTier(name: string): EloquentTier {
  if (name.startsWith('__') || PLUMBING.test(name)) return 'hidden'
  if (COMMON.has(name) || COMMON_PREFIX.test(name)) return 'common'
  return 'more'
}

/** A framework method: declared in Illuminate\…, not in the project's own model */
export function isFrameworkMethod(declaringClass: string | undefined): boolean {
  return !!declaringClass && declaringClass.startsWith('Illuminate\\')
}
