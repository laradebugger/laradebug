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
  // on a relation
  'attach',
  'detach',
  'sync',
  'syncWithoutDetaching',
  'toggle',
  'associate',
  'dissociate',
  'createMany',
  'saveMany',
  'save',
  'updateExistingPivot',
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

// What `$model->` offers from the framework, after the model's properties and own methods
const INSTANCE_COMMON = new Set([
  // writing
  'save',
  'saveQuietly',
  'update',
  'updateQuietly',
  'delete',
  'deleteQuietly',
  'forceDelete',
  'restore',
  'fill',
  'forceFill',
  'push',
  'touch',
  'increment',
  'decrement',
  'replicate',
  // reloading and relations
  'refresh',
  'fresh',
  'load',
  'loadMissing',
  'loadCount',
  'loadSum',
  'relationLoaded',
  // looking
  'toArray',
  'toJson',
  'getKey',
  'getAttribute',
  'getAttributes',
  'getOriginal',
  'getChanges',
  'getDirty',
  'isDirty',
  'isClean',
  'wasChanged',
  'trashed',
  'is',
  'isNot',
  'attributesToArray'
])

const INSTANCE_PLUMBING = new RegExp(
  [
    '^(set|unset)[A-Z]',
    '^new[A-Z]',
    '^qualify',
    '^(resolve|resolveChild)\\w*RouteBinding',
    '^offset(Exists|Get|Set|Unset)$',
    '^has\\w*(Mutator|Cast)$',
    '^(sync|discard)\\w*(Original|Changes)',
    '^(jsonSerialize|escapeWhenCastingToString|originalIsEquivalent|totallyGuarded)$',
    '^uses(Timestamps|UniqueIds)$',
    '^touch(Owners|es)$',
    '^freshTimestamp',
    '^(joiningTable|getMorphClass|getForeignKey|getRouteKey|getRouteKeyName)'
  ].join('|')
)

export function eloquentInstanceTier(name: string): EloquentTier {
  if (name.startsWith('__')) return 'hidden'
  // first: the static plumbing rules would take isDirty and isClean for checks like isUnguarded
  if (INSTANCE_COMMON.has(name)) return 'common'
  if (PLUMBING.test(name) || INSTANCE_PLUMBING.test(name)) return 'hidden'
  return 'more'
}

// What a collection offers: everyday first, the rest after two letters, plumbing never
const COLLECTION_COMMON = new Set([
  'first',
  'last',
  'map',
  'filter',
  'each',
  'pluck',
  'count',
  'sum',
  'avg',
  'min',
  'max',
  'sortBy',
  'sortByDesc',
  'sortKeys',
  'where',
  'whereIn',
  'whereNotIn',
  'whereNull',
  'firstWhere',
  'groupBy',
  'keyBy',
  'toArray',
  'toJson',
  'values',
  'keys',
  'isEmpty',
  'isNotEmpty',
  'contains',
  'unique',
  'take',
  'skip',
  'slice',
  'mapWithKeys',
  'flatten',
  'flatMap',
  'chunk',
  'implode',
  'join',
  'reject',
  'merge',
  'only',
  'except',
  'diff',
  'intersect',
  'push',
  'put',
  'get',
  'has',
  'all',
  'reverse',
  'search',
  'collapse',
  'random',
  'shuffle',
  'sum',
  'reduce',
  'dd',
  'dump',
  // an Eloquent collection
  'load',
  'loadMissing',
  'fresh',
  'find',
  'modelKeys',
  'toQuery'
])
const COLLECTION_PLUMBING =
  /^(__|offset(Exists|Get|Set|Unset)$|getIterator$|getCachingIterator$|jsonSerialize$|escapeWhenCastingToString$|macro$|mixin$|hasMacro$|flushMacros$|proxy$)/

export function collectionTier(name: string): EloquentTier {
  if (COLLECTION_PLUMBING.test(name)) return 'hidden'
  return COLLECTION_COMMON.has(name) ? 'common' : 'more'
}
