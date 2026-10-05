import { describe, it, expect } from 'vitest'
import { parseStageable } from '../sqlStage'

describe('parseStageable', () => {
  it('reads the board statement: one table, literal SETs, the primary key in a list', () => {
    expect(
      parseStageable(
        "update deployments set status = 'pending' where id in (1281, 1279, 1266, 1263, 1259, 1255, 1251)",
        'id'
      )
    ).toEqual({
      table: 'deployments',
      kind: 'update',
      keyColumn: 'id',
      keys: [1281, 1279, 1266, 1263, 1259, 1255, 1251],
      set: { status: 'pending' }
    })
  })

  it('reads a delete, quoted names, several literals of each kind, a trailing semicolon', () => {
    expect(parseStageable('DELETE FROM `users` WHERE "id" = 3;', 'id')).toEqual({
      table: 'users',
      kind: 'delete',
      keyColumn: 'id',
      keys: [3],
      set: {}
    })
    expect(
      parseStageable(
        "update t set a = 1, b = 'x''y', c = null, d = true, e = -2.5, f = 'it\\'s' where id = 'k1'",
        'id'
      )
    ).toEqual({
      table: 't',
      kind: 'update',
      keyColumn: 'id',
      keys: ['k1'],
      set: { a: 1, b: "x'y", c: null, d: true, e: -2.5, f: "it's" }
    })
    expect(parseStageable('update T set a = 1 where ID = 2', 'id')?.keyColumn).toBe('id')
  })

  it.each([
    ['an expression in SET', 'update t set status = other where id = 1'],
    ['a function in SET', 'update t set a = now() where id = 1'],
    ['a subquery in WHERE', 'update t set a = 1 where id in (select id from u)'],
    ['a column that is not the primary key', 'update t set a = 1 where site_id = 1'],
    ['OR in WHERE', 'update t set a = 1 where id = 1 or id = 2'],
    ['no WHERE', 'update t set a = 1'],
    ['LIMIT', 'update t set a = 1 where id = 1 limit 1'],
    ['an INSERT', 'insert into t (a) values (1)'],
    ['two statements', 'update t set a = 1 where id = 1; delete from t'],
    ['a join', 'update t join u on u.id = t.u set t.a = 1 where t.id = 1']
  ])('refuses %s', (_name, sql) => {
    expect(parseStageable(sql, 'id')).toBeNull()
  })

  it('refuses a table without a primary key', () => {
    expect(parseStageable('update t set a = 1 where id = 1', null)).toBeNull()
  })
})
