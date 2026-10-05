import { describe, it, expect, vi } from 'vitest'
import {
  isBlacklisted,
  withinProject,
  runRequestText,
  describeToolResult,
  createProjectTools,
  createDatabaseTools,
  describeTableText,
  queryResultText
} from '../projectTools'
import { ToolRequests } from '../toolRequests'
import type { ToolRequest } from '../../../../shared/types'
import type { EnvironmentAssessment } from '../../../../shared/environment'
import { EDIT_FIRST_MESSAGE } from '../../../../shared/types'
import { isDeclinedText, DECLINED_TEXT, CANCELLED_TEXT, STAGED_TEXT } from '../runSummary'
import { createMockExecutionResult } from '../../__tests__/testUtils'

describe('projectTools', () => {
  it('blocks secret files by name and pattern', () => {
    expect(isBlacklisted('.env')).toBe(true)
    expect(isBlacklisted('config/.env.local')).toBe(true)
    expect(isBlacklisted('storage/oauth-private.key')).toBe(true)
    expect(isBlacklisted('app/Models/User.php')).toBe(false)
  })

  it('keeps paths inside the project', () => {
    expect(withinProject('/proj', 'app/Models/User.php')).toBe('/proj/app/Models/User.php')
    expect(withinProject('/proj', '../other/x.php')).toBeNull()
    expect(withinProject('/proj', '/etc/passwd')).toBeNull()
    expect(withinProject('/proj', '/proj/routes/web.php')).toBe('/proj/routes/web.php')
  })

  it('turns a run outcome into text for the model', () => {
    expect(runRequestText({ type: 'deny' })).toBe('The user declined to run this code.')
    expect(runRequestText({ type: 'cancelled', reason: 'x' })).toBe(
      'The run was cancelled by the user.'
    )
    expect(
      runRequestText({ type: 'result', result: createMockExecutionResult({ status: 'ok' }) })
    ).toMatch(/^Status: ok/)
    expect(runRequestText({ type: 'allow', always: false })).toBe(
      'The run was cancelled by the user.'
    )
  })

  it('summarises tool outputs in one line', () => {
    expect(describeToolResult('read_file', { path: 'a.php', content: 'a\nb\nc' })).toBe('3 lines')
    expect(describeToolResult('list_directory', { path: 'app', files: [{}, {}] })).toBe('2 entries')
    expect(describeToolResult('find_file', { query: 'User', matches: ['a', 'b', 'c'] })).toBe(
      '3 matches'
    )
    expect(describeToolResult('execute_tinker', 'Status: ok (3 ms)\nResults:')).toBe(
      'Status: ok (3 ms)'
    )
    expect(describeToolResult('read_file', { error: 'Access denied' })).toBe('Access denied')
  })
  it('tells the model the deny message when there is one, else the declined text', () => {
    expect(runRequestText({ type: 'deny' })).toBe(DECLINED_TEXT)
    expect(runRequestText({ type: 'deny', message: EDIT_FIRST_MESSAGE })).toBe(EDIT_FIRST_MESSAGE)
  })

  it('recognises every text a declined run can come back as', () => {
    for (const t of [DECLINED_TEXT, CANCELLED_TEXT, EDIT_FIRST_MESSAGE]) {
      expect(isDeclinedText(t)).toBe(true)
    }
    expect(isDeclinedText('Status: ok (3 ms)')).toBe(false)
  })

  it('records a denied execute_tinker call id in the denied set', async () => {
    const requests = new ToolRequests()
    const seen: string[] = []
    requests.on('request', (r) => seen.push(r.id))
    const denied = new Set<string>()
    const tools = createProjectTools({ conversationId: 'c', requests } as never, '/proj', denied)
    const p = tools.execute_tinker.execute!({ code: '1' }, { toolCallId: 'tc1' } as never)
    await vi.waitFor(() => expect(seen).toEqual(['tc1']))
    requests.answer('tc1', { behavior: 'deny' })
    expect(await p).toBe(DECLINED_TEXT)
    expect(denied.has('tc1')).toBe(true)
    requests.stop()
  })
  describe('database tools', () => {
    const description = {
      table: 'sites',
      columns: [
        { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true },
        { name: 'name', type: 'varchar(191)', nullable: true, default: null, isPrimary: false },
        { name: 'server_id', type: 'int', nullable: false, default: null, isPrimary: false }
      ],
      foreignKeys: [{ column: 'server_id', referencedTable: 'servers', referencedColumn: 'id' }],
      rowCount: 31,
      timestamps: ['created_at', 'updated_at']
    }
    const db = {
      describe: vi.fn(async () => description),
      query: vi.fn(async () => ({
        columns: ['id', 'name'],
        rows: [
          { id: 1, name: 'a' },
          { id: 2, name: 'b' }
        ],
        total: 2,
        truncated: true,
        ms: 4
      }))
    }
    const run = (database?: unknown) =>
      ({ conversationId: 'c', database, db, requests: new ToolRequests() }) as never

    it('exists only when the run has a database context', () => {
      expect(Object.keys(createDatabaseTools(run()))).toEqual([])
      expect(Object.keys(createDatabaseTools(run({ projectPath: '/proj' })))).toEqual([
        'database_describe',
        'database_query',
        'database_write'
      ])
    })

    it('describes a table as text the model reads, and names a missing one', async () => {
      const tools = createDatabaseTools(run({ projectPath: '/proj' }))
      const text = await tools.database_describe.execute!({ table: 'sites' }, {
        toolCallId: 't'
      } as never)
      expect(text).toContain('table sites (31 rows)')
      expect(text).toContain('id int pk')
      expect(text).toContain('name varchar(191) null')
      expect(text).toContain('server_id int → servers.id')
      expect(text).toContain('timestamps: created_at, updated_at')
      db.describe.mockRejectedValueOnce(new Error('No table named nope'))
      expect(
        await tools.database_describe.execute!({ table: 'nope' }, { toolCallId: 't' } as never)
      ).toBe('error: No table named nope')
    })

    it('runs a read as a bounded table and refuses a write without calling the reader', async () => {
      const tools = createDatabaseTools(run({ projectPath: '/proj' }))
      db.query.mockClear()
      const text = await tools.database_query.execute!({ sql: 'select id, name from sites' }, {
        toolCallId: 't'
      } as never)
      expect(text).toMatch(/^2 rows \(4 ms\), more not shown/)
      expect(text).toContain('| id | name |')
      expect(text).toContain('| 1 | a |')
      expect(db.query).toHaveBeenCalledWith({ projectPath: '/proj' }, 'select id, name from sites')
      db.query.mockClear()
      const refused = await tools.database_query.execute!({ sql: 'delete from sites' }, {
        toolCallId: 't'
      } as never)
      expect(refused).toMatch(/^error: .*database_write/)
      expect(db.query).not.toHaveBeenCalled()
    })

    it('summarises the tool results in one line', () => {
      expect(describeToolResult('database_describe', describeTableText(description))).toBe(
        '3 columns · 31 rows'
      )
      expect(
        describeToolResult(
          'database_query',
          queryResultText({ columns: ['id'], rows: [{ id: 1 }], total: 1, truncated: false, ms: 3 })
        )
      ).toBe('1 row · 3 ms')
      expect(describeToolResult('database_query', 'error: boom')).toBe('error: boom')
    })
  })
  describe('database_write', () => {
    const description = {
      table: 'deployments',
      columns: [{ name: 'id', type: 'int', nullable: false, default: null, isPrimary: true }],
      foreignKeys: [],
      rowCount: 10,
      timestamps: []
    }
    function setup() {
      const requests = new ToolRequests()
      const seen: ToolRequest[] = []
      requests.on('request', (r: ToolRequest) => seen.push(r))
      const db = {
        describe: vi.fn(async () => description),
        query: vi.fn(),
        dryRun: vi.fn(
          async (): Promise<{ affected: number | null; ms: number; notDryRun: string | null }> => ({
            affected: 2,
            ms: 3,
            notDryRun: null
          })
        ),
        affecting: vi.fn(async () => ({ affected: 2, ms: 12 })),
        environment: vi.fn(
          async (): Promise<{ assessment: EnvironmentAssessment; allowWrites: boolean }> => ({
            assessment: { name: 'local', production: false, reasons: [] },
            allowWrites: false
          })
        )
      }
      const denied = new Set<string>()
      const staged = new Set<string>()
      const tools = createDatabaseTools(
        {
          conversationId: 'c',
          projectPath: '/proj',
          database: { projectPath: '/proj' },
          db,
          requests
        } as never,
        { denied, staged }
      )
      return { requests, seen, db, tools, denied, staged }
    }
    const call = (tools: Record<string, { execute?: unknown }>, sql: string, id = 'w1') =>
      (tools.database_write.execute as (i: unknown, o: unknown) => Promise<string>)(
        { sql },
        { toolCallId: id }
      )

    it('refuses DDL, reads and several statements without a dry run', async () => {
      const { tools, db } = setup()
      for (const sql of [
        'drop table deployments',
        'select 1',
        'update t set a = 1; drop table t'
      ]) {
        expect(await call(tools, sql)).toMatch(/^error: .*UPDATE, DELETE or INSERT/)
      }
      expect(db.dryRun).not.toHaveBeenCalled()
    })

    it('answers DDL with a migration, on every environment', async () => {
      const { tools } = setup()
      for (const sql of ['alter table deployments add column x int', 'drop table deployments']) {
        expect(await call(tools, sql)).toMatch(/migration/)
      }
    })

    it('refuses writes on production unless the project allows them, before any dry run', async () => {
      const { tools, db, seen } = setup()
      db.environment.mockResolvedValueOnce({
        assessment: { name: 'production', production: true, reasons: ['APP_ENV is production'] },
        allowWrites: false
      })
      const text = await call(tools, 'delete from deployments where id = 3')
      expect(text).toMatch(/^error: .*production/)
      expect(text).toContain('APP_ENV is production')
      expect(db.dryRun).not.toHaveBeenCalled()
      expect(seen).toHaveLength(0)
    })

    it('puts the production reasons on the card when the project allows writes there', async () => {
      const { tools, db, seen, requests } = setup()
      db.environment.mockResolvedValueOnce({
        assessment: {
          name: 'production',
          production: true,
          reasons: ['the database is shop_prod']
        },
        allowWrites: true
      })
      const pending = call(tools, 'delete from deployments where id = 3')
      await vi.waitFor(() => expect(seen).toHaveLength(1))
      expect(seen[0].write?.production).toEqual(['the database is shop_prod'])
      requests.answer('w1', { behavior: 'deny' })
      await pending
      requests.stop()
    })

    it('dry-runs, asks with a write card, and commits on Commit', async () => {
      const { tools, seen, requests, db } = setup()
      const sql = "update deployments set status = 'pending' where id in (1, 2)"
      const pending = call(tools, sql)
      await vi.waitFor(() => expect(seen).toHaveLength(1))
      expect(seen[0]).toMatchObject({
        id: 'w1',
        kind: 'write',
        toolName: 'database_write',
        description: 'Update deployments',
        write: {
          sql,
          table: 'deployments',
          kind: 'update',
          affected: 2,
          dryRunMs: 3,
          error: null,
          notDryRun: null,
          production: null,
          stageable: true
        }
      })
      expect(db.affecting).not.toHaveBeenCalled()
      requests.answer('w1', { behavior: 'commit' })
      expect(await pending).toBe('changed 2 rows (12 ms)')
      // Commit is held to the count the card showed
      expect(db.affecting).toHaveBeenCalledWith({ projectPath: '/proj' }, sql, 2)
      requests.stop()
    })

    it('answers Stage and Deny with their texts and records the outcome', async () => {
      const { tools, seen, requests, db, denied, staged } = setup()
      const a = call(tools, 'delete from deployments where id = 3', 'w2')
      await vi.waitFor(() => expect(seen).toHaveLength(1))
      expect(seen[0].description).toBe('Delete deployments')
      requests.answer('w2', { behavior: 'stage' })
      expect(await a).toBe(STAGED_TEXT)
      expect(staged.has('w2')).toBe(true)
      const b = call(tools, 'delete from deployments where id = 4', 'w3')
      await vi.waitFor(() => expect(seen).toHaveLength(2))
      requests.answer('w3', { behavior: 'deny' })
      expect(await b).toBe(DECLINED_TEXT)
      expect(denied.has('w3')).toBe(true)
      expect(db.affecting).not.toHaveBeenCalled()
      requests.stop()
    })

    it('marks an insert and a non-key WHERE not stageable, and shows a failed dry run with its error', async () => {
      const { tools, seen, requests, db } = setup()
      void call(tools, 'insert into deployments (id) values (9)', 'i1')
      await vi.waitFor(() => expect(seen).toHaveLength(1))
      expect(seen[0].write).toMatchObject({ kind: 'insert', stageable: false })
      expect(seen[0].description).toBe('Insert deployments')
      void call(tools, 'update deployments set a = 1 where site_id = 1', 'i2')
      await vi.waitFor(() => expect(seen).toHaveLength(2))
      expect(seen[1].write!.stageable).toBe(false)
      db.dryRun.mockRejectedValueOnce(new Error('no such column: nope'))
      void call(tools, 'update deployments set nope = 1 where id = 1', 'i3')
      await vi.waitFor(() => expect(seen).toHaveLength(3))
      expect(seen[2].write).toMatchObject({ affected: null, error: 'no such column: nope' })
      requests.stop()
    })

    it('stages only when the dry run changed exactly the rows the keys name', async () => {
      const { tools, seen, requests, db } = setup()
      db.dryRun.mockResolvedValueOnce({ affected: 0, ms: 1, notDryRun: null })
      void call(tools, 'delete from deployments where id = 3', 's1')
      await vi.waitFor(() => expect(seen).toHaveLength(1))
      expect(seen[0].write!.stageable).toBe(false)
      requests.stop()
    })

    it('shows a write that could not be dry-run, commits it without a count, never stages it', async () => {
      const { tools, seen, requests, db } = setup()
      db.dryRun.mockResolvedValueOnce({
        affected: null,
        ms: 0,
        notDryRun: 'deployments uses MyISAM, which cannot roll back'
      })
      const pending = call(tools, 'delete from deployments where id = 3', 'n1')
      await vi.waitFor(() => expect(seen).toHaveLength(1))
      expect(seen[0].write).toMatchObject({
        affected: null,
        notDryRun: 'deployments uses MyISAM, which cannot roll back',
        stageable: false
      })
      requests.answer('n1', { behavior: 'commit' })
      await pending
      expect(db.affecting).toHaveBeenCalledWith(
        { projectPath: '/proj' },
        'delete from deployments where id = 3',
        null
      )
      requests.stop()
    })

    it('throws when a commit fails, so the row reads failed', async () => {
      const { tools, seen, requests, db } = setup()
      db.affecting.mockRejectedValueOnce(
        new Error('the statement now changes 700 rows (the card said 2)')
      )
      const pending = call(tools, 'update deployments set a = 1 where id in (1, 2)', 'f1')
      await vi.waitFor(() => expect(seen).toHaveLength(1))
      requests.answer('f1', { behavior: 'commit' })
      await expect(pending).rejects.toThrow('now changes 700 rows')
      requests.stop()
    })
  })
})
