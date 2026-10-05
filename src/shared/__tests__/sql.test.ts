import { describe, it, expect } from 'vitest'
import { statementKind, isWriteKind, tablesIn, writeVerb, singleDdl } from '../sql'

describe('statementKind', () => {
  it('names the reads, including CTEs that select, EXPLAIN and PRAGMA lookups', () => {
    for (const sql of [
      'select 1',
      '  SELECT * FROM users',
      'with x as (select 1) select * from x',
      'WITH a AS (SELECT 1), b AS (SELECT 2) SELECT * FROM a, b',
      'explain select 1',
      'show tables',
      'describe users',
      'desc users',
      'pragma table_info(users)',
      'values (1, 2)'
    ]) {
      expect(statementKind(sql), sql).toBe('read')
    }
  })

  it('names the writes, including a CTE that writes', () => {
    for (const sql of [
      'insert into t (a) values (1)',
      'update t set a = 1',
      'delete from t where id = 1',
      'replace into t values (1)',
      'with x as (select 1) delete from t where id in (select * from x)',
      'merge into t using s on t.id = s.id when matched then update set a = 1'
    ]) {
      expect(statementKind(sql), sql).toBe('write')
    }
    expect(isWriteKind('write')).toBe(true)
    expect(isWriteKind('read')).toBe(false)
  })

  it('names DDL, including a PRAGMA that sets something', () => {
    for (const sql of [
      'create table t (id int)',
      'alter table t add column a int',
      'drop table t',
      'truncate t',
      'truncate table t',
      'rename table a to b',
      'grant all on t to u',
      'pragma writable_schema = 1'
    ]) {
      expect(statementKind(sql), sql).toBe('ddl')
    }
  })

  it('names more than one statement, but not a semicolon inside a string or at the end', () => {
    expect(statementKind('select 1; delete from t')).toBe('multi')
    expect(statementKind('select 1;\n-- a comment\ndrop table t')).toBe('multi')
    expect(statementKind("select ';' as x;")).toBe('read')
    expect(statementKind('select 1;')).toBe('read')
    expect(statementKind('select "a;b" from t; ')).toBe('read')
  })

  it('names nothing but comments and whitespace empty', () => {
    expect(statementKind('')).toBe('empty')
    expect(statementKind('  \n')).toBe('empty')
    expect(statementKind('-- just a note')).toBe('empty')
    expect(statementKind('/* block */')).toBe('empty')
    expect(statementKind('/* lead */ select 1 -- trail')).toBe('read')
  })
})

describe('statementKind refuses writes dressed as reads', () => {
  it.each([
    [
      'a data-modifying CTE (Postgres)',
      'with d as (delete from users returning *) select * from d'
    ],
    ['an update inside a CTE', 'with u as (update t set a = 1 returning id) select * from u'],
    ['EXPLAIN ANALYZE of a delete', 'explain analyze delete from users'],
    ['EXPLAIN (ANALYZE) of a delete', 'explain (analyze) delete from users'],
    ['EXPLAIN ANALYZE of a select (it runs, but reads)', null],
    ['SELECT INTO a table', 'select * into evil from users'],
    ['SELECT INTO OUTFILE', "select * from users into outfile '/tmp/x'"],
    ['SELECT INTO DUMPFILE', "select 1 into dumpfile '/tmp/x'"],
    ['a PRAGMA in call form that sets', 'pragma user_version(5)'],
    ['journal_mode in call form', 'pragma journal_mode(wal)'],
    [
      'a MySQL executable comment',
      '/*!DELETE FROM users WHERE id IN (*/ select id from teams /*!)*/'
    ],
    ['a versioned executable comment', 'select 1 /*!50000 , (delete from t) */'],
    [
      'a backslash the next dialect does not escape',
      "with x as (select '\\') delete from t returning 1 --') select 1"
    ],
    ['a dash comment MySQL does not take', 'select 1 --1; delete from t'],
    ['a hash Postgres does not take', 'select 1 # 1; delete from t'],
    ['a backslash quote hiding a semicolon', "select '\\' ; delete from t; -- '"]
  ])('%s', (_name, sql) => {
    if (sql === null) return
    expect(statementKind(sql)).not.toBe('read')
  })

  it('still reads the ordinary forms', () => {
    expect(statementKind('explain analyze select * from users')).toBe('read')
    expect(statementKind('pragma table_info(users)')).toBe('read')
    expect(statementKind('pragma foreign_key_list(users)')).toBe('read')
    expect(statementKind("select 'a -- b' as c")).toBe('read')
    expect(statementKind('select * from t -- a comment')).toBe('read')
    expect(statementKind('with x as (select 1) select * from x')).toBe('read')
  })
})

describe('tablesIn', () => {
  it('lists the tables a query names, de-quoted, in order, once each', () => {
    expect(
      tablesIn(
        'select s.name from deployments d join sites st on st.id = d.site_id join "servers" s on s.id = st.server_id join `sites` x on 1=1'
      )
    ).toEqual(['deployments', 'sites', 'servers'])
    expect(tablesIn('update t set a = 1 where id = 1')).toEqual(['t'])
    expect(tablesIn('insert into x.y (a) values (1)')).toEqual(['x.y'])
    expect(tablesIn('delete from [users] where id = 1')).toEqual(['users'])
  })

  it('reads the tables DDL names, as migrate --pretend prints them', () => {
    expect(tablesIn('alter table "users" add column "x" varchar')).toEqual(['users'])
    expect(tablesIn('create table if not exists `ld_teams` (id int)')).toEqual(['ld_teams'])
    expect(tablesIn('drop table if exists old_imports')).toEqual(['old_imports'])
    expect(tablesIn('create index "users_x_index" on "users" ("x")')).toEqual(['users'])
    expect(tablesIn('create unique index ux on teams (name)')).toEqual(['teams'])
  })

  it('skips subqueries after FROM and returns nothing for no table', () => {
    expect(tablesIn('select * from (select 1) as sub join other o on 1=1')).toEqual(['other'])
    expect(tablesIn('select 1')).toEqual([])
    expect(tablesIn("select * from t where name = 'from nowhere'")).toEqual(['t'])
  })
})

describe('writeVerb', () => {
  it('names one UPDATE, DELETE or INSERT, and nothing else', () => {
    expect(writeVerb("update t set a = 'x' where id = 1")).toBe('update')
    expect(writeVerb('delete from t where id = 1;')).toBe('delete')
    expect(writeVerb('insert into t (a) values (1)')).toBe('insert')
    for (const sql of [
      'select 1',
      'drop table t',
      'truncate t',
      'update t set a = 1; drop table t',
      '/*!50000 update t set a = 1 */',
      'replace into t values (1)',
      'with x as (select 1) delete from t',
      '',
      // a comment or a second statement under either quoting convention: never a write
      'update t set a = 1--1; drop table t',
      'update t set a = 1 # x; drop table t',
      "update t set a = 'x\\'; drop table t; -- '",
      '/* why */ update t set a = 1',
      'update t set a = 1 -- trailing note'
    ]) {
      expect(writeVerb(sql), sql).toBeNull()
    }
  })
})

describe('singleDdl', () => {
  it('names one DDL statement and nothing else', () => {
    expect(singleDdl('drop table waitlist')).toBe('drop')
    expect(singleDdl('ALTER TABLE users ADD x int;')).toBe('alter')
    expect(singleDdl('truncate table sessions')).toBe('truncate')
    for (const sql of [
      'drop table a; drop table b',
      'drop table a -- why',
      'drop table a # x; drop table b',
      '/* note */ drop table a',
      '/*!50000 drop table a */',
      "alter table a comment = 'x'; drop table b",
      'update t set a = 1',
      'select 1',
      '',
      // break glass is for schema changes, not privileges or connection settings
      "grant all on *.* to 'x'@'%'",
      'revoke all on shop.* from deploy',
      'pragma writable_schema = 1',
      'pragma foreign_keys = off',
      "create user 'x' identified by 'y'",
      'alter user deploy with superuser',
      'create role admin'
    ]) {
      expect(singleDdl(sql), sql).toBeNull()
    }
  })
})
