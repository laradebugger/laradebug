import { describe, it, expect } from 'vitest'
import { eloquentTier, eloquentInstanceTier } from './eloquentMembers'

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
