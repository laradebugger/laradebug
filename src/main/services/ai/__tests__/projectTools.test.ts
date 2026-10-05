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
import { EDIT_FIRST_MESSAGE } from '../../../../shared/types'
import { isDeclinedText, DECLINED_TEXT, CANCELLED_TEXT } from '../runSummary'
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
        'database_query'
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
})
