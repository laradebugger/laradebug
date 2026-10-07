// What to offer for a resolved type, in the order to offer it (`sort` is Monaco's sortText):
//   model       attributes, accessors and relations, relation queries, own methods, everyday calls
//   builder     the model's scopes, the everyday builder calls (the rest after two letters)
//   collection  the everyday collection methods (the rest after two letters)
//   class       its properties, then its instance methods
//   static      (before ::) static methods, enum cases, constants, `class`
// Plumbing never: magic methods, the Eloquent/collection internals in the tier lists.

import type { MethodInfo } from '@shared/types'
import type { Oracle, PhpType } from './typeResolver'
import {
  eloquentTier,
  eloquentInstanceTier,
  isFrameworkMethod,
  collectionTier
} from '../eloquentMembers'

export interface MemberItem {
  label: string
  kind: 'method' | 'property' | 'relation' | 'relationQuery' | 'case' | 'constant' | 'keyword'
  sort: string
  detail: string
  method?: MethodInfo
}

const EB = 'Illuminate\\Database\\Eloquent\\Builder'
const MODEL = 'Illuminate\\Database\\Eloquent\\Model'
const ACCESSOR_METHOD = /^(get|set)[A-Z]\w*Attribute$/
const isMagic = (name: string) => name.startsWith('__')
const short = (cls: string) => cls.split('\\').pop() ?? cls

const method = (m: MethodInfo, sort: string, detail: string): MemberItem => ({
  label: m.name,
  kind: 'method',
  sort: sort + m.name,
  detail,
  method: m
})

export async function memberItems(
  type: PhpType,
  partial: string,
  oracle: Oracle
): Promise<MemberItem[]> {
  const typed = partial.length
  const offered = (tier: 'common' | 'more' | 'hidden') =>
    tier === 'common' || (tier === 'more' && typed >= 2)
  const out: MemberItem[] = []
  const seen = new Set<string>()
  const push = (item: MemberItem) => {
    if (seen.has(item.label)) return
    seen.add(item.label)
    out.push(item)
  }

  switch (type.kind) {
    case 'model': {
      for (const p of await oracle.modelProperties(type.name)) {
        if (p.type === 'attribute') {
          push({
            label: p.name,
            kind: 'property',
            sort: '0' + p.name,
            detail: p.dataType || 'attribute'
          })
        } else if (p.type === 'accessor') {
          push({ label: p.name, kind: 'property', sort: '1' + p.name, detail: 'accessor' })
        } else {
          push({
            label: p.name,
            kind: 'relation',
            sort: '1' + p.name,
            detail: p.relationshipType || 'relationship'
          })
          push({
            label: p.name + '()',
            kind: 'relationQuery',
            sort: '2' + p.name,
            detail: `${p.relationshipType || 'relationship'} query`
          })
        }
      }
      const members = await oracle.members(type.name)
      for (const m of members?.methods ?? []) {
        if (
          m.isStatic ||
          isMagic(m.name) ||
          ACCESSOR_METHOD.test(m.name) ||
          seen.has(m.name + '()')
        )
          continue
        const framework = isFrameworkMethod(m.declaringClass)
        const tier = framework ? eloquentInstanceTier(m.name) : 'common'
        if (!offered(tier)) continue
        push(
          method(
            m,
            !framework ? '3' : tier === 'common' ? '4' : '5',
            framework ? 'method' : short(type.name)
          )
        )
      }
      break
    }

    case 'builder': {
      if (type.model)
        for (const s of await scopesOf(type.model, oracle)) push(method(s, '0', 'scope'))
      const members = (await oracle.members(type.cls)) ?? (await oracle.members(EB))
      for (const m of members?.methods ?? []) {
        if (m.isStatic || isMagic(m.name) || !offered(eloquentTier(m.name))) continue
        push(method(m, eloquentTier(m.name) === 'common' ? '1' : '2', short(type.cls)))
      }
      break
    }

    case 'collection': {
      const members = await oracle.members(type.cls)
      for (const m of members?.methods ?? []) {
        if (m.isStatic || isMagic(m.name)) continue
        const tier = collectionTier(m.name)
        if (!offered(tier)) continue
        push(method(m, tier === 'common' ? '0' : '1', short(type.cls)))
      }
      break
    }

    case 'factory': {
      for (const m of (await oracle.members(type.cls))?.methods ?? []) {
        if (m.isStatic || isMagic(m.name)) continue
        push(method(m, '1', short(type.cls)))
      }
      break
    }

    case 'class': {
      const members = await oracle.members(type.name)
      for (const p of members?.properties ?? []) {
        if (p.isStatic) continue
        push({ label: p.name, kind: 'property', sort: '0' + p.name, detail: p.type ?? 'property' })
      }
      for (const m of members?.methods ?? []) {
        if (m.isStatic || isMagic(m.name)) continue
        push(method(m, '1', short(type.name)))
      }
      break
    }

    case 'static': {
      const members = await oracle.members(type.name)
      for (const c of members?.constants ?? []) {
        if (c.kind === 'case') {
          push({
            label: c.name,
            kind: 'case',
            sort: '0' + c.name,
            detail: c.value !== null ? `case = ${JSON.stringify(c.value)}` : 'case'
          })
        }
      }
      if (members?.ancestors.includes(MODEL)) {
        for (const s of await scopesOf(type.name, oracle)) push(method(s, '0', 'scope'))
        for (const m of members.methods) {
          if (!m.isStatic || isMagic(m.name)) continue
          const framework = isFrameworkMethod(m.declaringClass)
          if (framework && !offered(eloquentTier(m.name))) continue
          push(
            method(
              m,
              !framework ? '0' : eloquentTier(m.name) === 'common' ? '1' : '2',
              framework ? 'static' : short(type.name)
            )
          )
        }
        // what Model::foo() forwards to a new query
        for (const m of (await oracle.members(EB))?.methods ?? []) {
          if (m.isStatic || isMagic(m.name) || !offered(eloquentTier(m.name))) continue
          push(method(m, eloquentTier(m.name) === 'common' ? '1' : '2', 'Eloquent'))
        }
      } else {
        for (const m of members?.methods ?? []) {
          if (!m.isStatic || isMagic(m.name)) continue
          push(method(m, '0', 'static'))
        }
        // a facade forwards static calls to the instance it resolves to
        const accessor = oracle.facadeAccessor(type.name)
        if (accessor && accessor !== type.name) {
          for (const m of (await oracle.members(accessor))?.methods ?? []) {
            if (m.isStatic || isMagic(m.name)) continue
            push(method(m, '1', `via ${short(accessor)}`))
          }
        }
      }
      for (const c of members?.constants ?? []) {
        if (c.kind === 'constant') {
          push({
            label: c.name,
            kind: 'constant',
            sort: '3' + c.name,
            detail: c.value !== null ? `= ${c.value}` : 'constant'
          })
        }
      }
      push({ label: 'class', kind: 'keyword', sort: '9class', detail: 'the class name' })
      break
    }
  }
  return out
}

/** A model's scopes, as main lists them: its own methods returning the Eloquent builder */
async function scopesOf(model: string, oracle: Oracle): Promise<MethodInfo[]> {
  const members = await oracle.members(model)
  return (members?.methods ?? []).filter(
    (m) => m.declaringClass === model && (m.returnType ?? '').replace(/^\\/, '') === EB
  )
}
