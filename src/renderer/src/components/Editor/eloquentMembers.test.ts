import { describe, it, expect } from 'vitest'
import { eloquentTier, eloquentInstanceTier, collectionTier } from './eloquentMembers'

describe('eloquentTier', () => {
  it('the everyday calls are common', () => {
    for (const name of [
      'find',
      'findOrFail',
      'first',
      'where',
      'whereHas',
      'orWhere',
      'with',
      'latest',
      'count',
      'pluck',
      'paginate',
      'create',
      'firstOrCreate',
      'all',
      'query'
    ])
      expect(eloquentTier(name), name).toBe('common')
  })

  it('the rest of the builder waits until you type', () => {
    for (const name of ['lockForUpdate', 'crossJoin', 'unionAll', 'withoutEvents', 'sharedLock'])
      expect(eloquentTier(name), name).toBe('more')
  })

  it('framework plumbing is never offered', () => {
    for (const name of [
      'bootHasEvents',
      'initializeHasUniqueIds',
      'clearBootedModels',
      'resolveConnection',
      'setConnectionResolver',
      'unsetEventDispatcher',
      'flushEventListeners',
      'cacheMutatedAttributes',
      'handleLazyLoadingViolationUsing',
      'preventLazyLoading',
      'preventsLazyLoading',
      'isUnguarded',
      'shouldBeStrict',
      'addNestedHavingQuery',
      'addGlobalScope',
      'getConnectionResolver',
      'encryptUsing',
      'currentEncrypter',
      'guessResourceName',
      'creating',
      'softDeleted',
      'restoring',
      'forceDeleted',
      'saved',
      'observe',
      'automaticallyEagerLoadRelationships',
      'withoutTouchingOn',
      'macro',
      'mixin'
    ])
      expect(eloquentTier(name), name).toBe('hidden')
    expect(eloquentTier('addSelect')).toBe('common')
  })

  describe('eloquentInstanceTier', () => {
    it('the everyday calls on a model are common', () => {
      for (const name of [
        'save',
        'update',
        'delete',
        'refresh',
        'fresh',
        'load',
        'loadMissing',
        'toArray',
        'isDirty',
        'getKey',
        'replicate',
        'getChanges',
        'increment',
        'trashed',
        'restore'
      ])
        expect(eloquentInstanceTier(name), name).toBe('common')
    })

    it('the rest waits until you type', () => {
      for (const name of ['getTable', 'saveOrFail', 'loadMorph', 'makeHidden', 'only'])
        expect(eloquentInstanceTier(name), name).toBe('more')
    })

    it('instance plumbing is never offered', () => {
      for (const name of [
        'setTable',
        'setTouchedRelations',
        'setConnection',
        'touchOwners',
        'newInstance',
        'newFromBuilder',
        'newQueryWithoutScopes',
        'qualifyColumn',
        'resolveRouteBinding',
        'offsetGet',
        'hasGetMutator',
        'hasAttributeSetMutator',
        'syncOriginal',
        'jsonSerialize',
        'bootIfNotBooted',
        'unsetRelation',
        'usesTimestamps',
        'totallyGuarded',
        'escapeWhenCastingToString'
      ])
        expect(eloquentInstanceTier(name), name).toBe('hidden')
    })
  })
})

describe('eloquentTier: relation verbs', () => {
  it('attach, sync, associate and friends are everyday on a relation', () => {
    for (const name of [
      'attach',
      'detach',
      'sync',
      'syncWithoutDetaching',
      'toggle',
      'associate',
      'dissociate',
      'createMany',
      'saveMany',
      'save'
    ])
      expect(eloquentTier(name), name).toBe('common')
  })
})

describe('collectionTier', () => {
  it('the everyday collection methods are common', () => {
    for (const name of [
      'first',
      'last',
      'map',
      'filter',
      'each',
      'pluck',
      'count',
      'sum',
      'sortBy',
      'where',
      'groupBy',
      'keyBy',
      'toArray',
      'values',
      'isEmpty',
      'contains',
      'unique',
      'firstWhere',
      'mapWithKeys',
      'load'
    ])
      expect(collectionTier(name), name).toBe('common')
  })
  it('the rest waits until you type', () => {
    for (const name of ['chunkWhile', 'sliding', 'pipeInto', 'mapSpread'])
      expect(collectionTier(name), name).toBe('more')
  })
  it('ArrayAccess, iterator, json and macro plumbing is never offered', () => {
    for (const name of [
      'offsetGet',
      'offsetExists',
      'getIterator',
      'getCachingIterator',
      'jsonSerialize',
      'macro',
      'mixin',
      'hasMacro',
      'flushMacros',
      'escapeWhenCastingToString',
      '__toString'
    ])
      expect(collectionTier(name), name).toBe('hidden')
  })
})
