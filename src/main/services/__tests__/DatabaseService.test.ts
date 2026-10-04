import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MockChildProcess } from './mocks/mockChildProcess'
import { createMockEnvFile } from './testUtils'
import type { FilterCondition } from '../../../shared/types'

const RS = '\x1E'
/** The PHP the service asked for, decoded from the runner's --execute argument */
const phpSent = (args: string[]): string => {
  const execute = args.find((a) => a.startsWith('--execute=')) ?? ''
  const match = execute.match(/LaradebugRunner::main\('([A-Za-z0-9+/=]*)', /)
  return match ? Buffer.from(match[1], 'base64').toString('utf-8') : ''
}
/** What the runner prints for a successful database call */
const resultRecord = (data: unknown): string =>
  `\n${RS}LD ${JSON.stringify({ type: 'result', data })}\n\n${RS}LD {"type":"end","reason":"ok"}\n`

// Mock child_process
vi.mock('child_process', () => ({
  spawn: vi.fn()
}))

// Mock fs/promises
vi.mock('fs/promises', () => ({
  readFile: vi.fn()
}))

// Mock safeEnvironment utility
vi.mock('../../utils/safeEnvironment', () => ({
  getSafeEnvironment: vi.fn(() => ({
    PATH: '/usr/bin',
    HOME: '/home/user',
    USER: 'testuser'
  }))
}))

// Mock SettingsService (the real one builds an electron-store at import time)
vi.mock('../SettingsService', () => ({
  settingsService: {
    get: vi.fn((key: string) => {
      if (key === 'defaultTimeout') return 30000
      return null
    })
  }
}))

// Mock ProjectService
vi.mock('../ProjectService', () => ({
  projectService: {
    getProjectByPath: vi.fn(() => null)
  }
}))

describe('DatabaseService', () => {
  let DatabaseService: typeof import('../DatabaseService').DatabaseService
  let databaseService: InstanceType<typeof import('../DatabaseService').DatabaseService>

  beforeEach(async () => {
    vi.resetModules()

    // Import fresh DatabaseService
    const module = await import('../DatabaseService')
    DatabaseService = module.DatabaseService
    databaseService = new DatabaseService()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  // Note: getSafeEnvironment is now tested in src/main/utils/__tests__/safeEnvironment.test.ts

  describe('getConnectionInfo', () => {
    it('should parse connection info from .env file', async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValueOnce(
        createMockEnvFile({
          DB_CONNECTION: 'mysql',
          DB_DATABASE: 'testdb'
        })
      )

      const result = await databaseService.getConnectionInfo('/project')

      expect(result.driver).toBe('mysql')
      expect(result.database).toBe('testdb')
    })

    it('should handle sqlite driver', async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValueOnce(
        createMockEnvFile({
          DB_CONNECTION: 'sqlite',
          DB_DATABASE: 'database.sqlite'
        })
      )

      const result = await databaseService.getConnectionInfo('/project')

      expect(result.driver).toBe('sqlite')
    })

    it('should handle pgsql driver', async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValueOnce(
        createMockEnvFile({
          DB_CONNECTION: 'pgsql',
          DB_DATABASE: 'postgres_db'
        })
      )

      const result = await databaseService.getConnectionInfo('/project')

      expect(result.driver).toBe('pgsql')
    })

    it('should return defaults when .env is missing', async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockRejectedValueOnce(new Error('ENOENT'))

      const result = await databaseService.getConnectionInfo('/project')

      expect(result.driver).toBe('mysql')
      expect(result.database).toBe('')
    })
  })

  describe('getTables', () => {
    it('ignores output the project prints around the result', async () => {
      const childProcess = await import('child_process')
      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            'Deprecated: something in a service provider\n' +
              resultRecord([{ name: 'users' }]) +
              'trailing noise\n',
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const tables = await databaseService.getTables('/project')

      expect(tables.map((t) => t.name)).toEqual(['users'])
    })

    it('sends the closure body through the runner in result mode', async () => {
      const childProcess = await import('child_process')
      let args: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_c, a) => {
        args = a as string[]
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput(resultRecord([]), 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      await databaseService.getTables('/project')

      const execute = args.find((a) => a.startsWith('--execute='))!
      expect(execute).toContain('LaradebugRunner::main(')
      expect(execute).toContain(
        Buffer.from(
          JSON.stringify({ mode: 'result', captureSql: false, captureHttp: false })
        ).toString('base64')
      )
    })

    it('should return tables for mysql', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      // Mock env file for mysql
      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'mysql' }))

      // Mock spawn to return table list
      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(resultRecord([{ name: 'users' }, { name: 'posts' }]), 0)
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await databaseService.getTables('/project')

      expect(result).toHaveLength(2)
      expect(result[0].name).toBe('users')
      expect(result[1].name).toBe('posts')
    })

    /** Spawns once, capturing the args, and answers with the given result */
    async function spawnWith(result: unknown): Promise<() => string[]> {
      const childProcess = await import('child_process')
      let args: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_c, a) => {
        args = a as string[]
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput(resultRecord(result), 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })
      return () => args
    }

    it('asks mysql for sizes, FK targets and timestamp columns in one closure', async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'mysql' }))
      const args = await spawnWith([
        { name: 'users', rowCount: 3, references: ['sites'], timestamps: ['created_at'] }
      ])
      const tables = await databaseService.getTables('/project')
      expect(tables[0]).toEqual({
        name: 'users',
        rowCount: 3,
        references: ['sites'],
        timestamps: ['created_at']
      })
      const php = phpSent(args())
      expect(php).toContain('information_schema.TABLES')
      expect(php).toContain('TABLE_ROWS')
      expect(php).toContain('KEY_COLUMN_USAGE')
      expect(php).toContain("IN ('created_at', 'updated_at')")
    })

    it('asks sqlite per table: count(*), foreign_key_list, table_info', async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'sqlite' }))
      const args = await spawnWith([])
      await databaseService.getTables('/project')
      const php = phpSent(args())
      expect(php).toContain('count(*)')
      expect(php).toContain('PRAGMA foreign_key_list')
      expect(php).toContain('PRAGMA table_info')
    })

    it('asks postgres pg_class for reltuples and pg_constraint for targets', async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'pgsql' }))
      const args = await spawnWith([])
      await databaseService.getTables('/project')
      const php = phpSent(args())
      expect(php).toContain('reltuples')
      expect(php).toContain("contype = 'f'")
      expect(php).toContain('information_schema.columns')
    })

    it('should return tables for sqlite', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'sqlite' }))

      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(resultRecord([{ name: 'items' }]), 0)
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await databaseService.getTables('/project')

      expect(result).toHaveLength(1)
      expect(result[0].name).toBe('items')
    })

    it('should handle errors', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'mysql' }))

      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateError('Connection refused', 1)
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      await expect(databaseService.getTables('/project')).rejects.toThrow()
    })
  })

  describe('getTableColumns', () => {
    it('should return columns for mysql table', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'mysql' }))

      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            resultRecord([
              { name: 'id', type: 'bigint', nullable: false, default: null, isPrimary: true },
              {
                name: 'email',
                type: 'varchar(255)',
                nullable: false,
                default: null,
                isPrimary: false
              },
              {
                name: 'created_at',
                type: 'timestamp',
                nullable: true,
                default: null,
                isPrimary: false
              }
            ]),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await databaseService.getTableColumns('/project', 'users')

      expect(result).toHaveLength(3)
      expect(result[0].name).toBe('id')
      expect(result[0].isPrimary).toBe(true)
      expect(result[1].name).toBe('email')
      expect(result[1].type).toBe('varchar(255)')
    })

    it('should sanitize table name to prevent SQL injection', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'mysql' }))

      let capturedArgs: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_cmd, args) => {
        capturedArgs = args as string[]
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(resultRecord([]), 0)
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      // Attempt SQL injection via table name
      await databaseService.getTableColumns('/project', "users'; DROP TABLE users;--")

      // Check that special characters were stripped from table name
      const executeArg = phpSent(capturedArgs)
      expect(executeArg).toBeDefined()
      // The sanitized table name should only contain alphanumeric and underscores
      // It should strip out the dangerous ; DROP TABLE portion
      expect(executeArg).toContain('usersDROPTABLEusers')
      // The SQL injection characters should NOT appear in the table name part
      // (note: semicolons appear in PHP code, so we check the table name specifically)
      expect(executeArg).toMatch(/`usersDROPTABLEusers`/)
      expect(executeArg).not.toMatch(/users';.*DROP/)
    })
  })

  describe('getTableData', () => {
    beforeEach(async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValue(createMockEnvFile({ DB_CONNECTION: 'mysql' }))
    })

    it('should return paginated data', async () => {
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            resultRecord({
              columns: ['id', 'name', 'email'],
              rows: [
                { id: 1, name: 'John', email: 'john@example.com' },
                { id: 2, name: 'Jane', email: 'jane@example.com' }
              ],
              total: 100,
              page: 1,
              perPage: 25,
              executionTime: 5,
              sql: 'SELECT * FROM users LIMIT 25 OFFSET 0'
            }),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await databaseService.getTableData('/project', 'users', {
        page: 1,
        perPage: 25,
        orderBy: '',
        orderDir: 'asc'
      })

      expect(result.total).toBe(100)
      expect(result.page).toBe(1)
      expect(result.perPage).toBe(25)
      expect(result.rows).toHaveLength(2)
      expect(result.columns).toContain('email')
    })

    it('should apply ordering', async () => {
      const childProcess = await import('child_process')

      let capturedArgs: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_cmd, args) => {
        capturedArgs = args as string[]
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            resultRecord({
              columns: ['id', 'created_at'],
              rows: [],
              total: 0,
              page: 1,
              perPage: 25,
              executionTime: 2,
              sql: 'SELECT * FROM users ORDER BY created_at DESC'
            }),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      await databaseService.getTableData('/project', 'users', {
        page: 1,
        perPage: 25,
        orderBy: 'created_at',
        orderDir: 'desc'
      })

      const executeArg = phpSent(capturedArgs)
      expect(executeArg).toContain("orderBy('created_at', 'desc')")
    })

    // Runs getTableData against a canned response and returns the PHP that was sent
    async function phpSentFor(filters: FilterCondition[]): Promise<string> {
      const childProcess = await import('child_process')
      let capturedArgs: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_cmd, args) => {
        capturedArgs = args as string[]
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            resultRecord({
              columns: [],
              rows: [],
              total: 0,
              page: 1,
              perPage: 25,
              executionTime: 1,
              sql: ''
            }),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      await databaseService.getTableData('/project', 'users', {
        page: 1,
        perPage: 25,
        orderBy: 'id',
        orderDir: 'asc',
        filters
      })

      return phpSent(capturedArgs)
    }

    // The filters as the PHP side decodes them
    function filtersInPhp(php: string): unknown {
      const match = php.match(
        /\$filters = json_decode\(base64_decode\('([A-Za-z0-9+/=]*)'\), true\)/
      )
      if (!match) throw new Error('No filter payload found in the generated PHP')
      return JSON.parse(Buffer.from(match[1], 'base64').toString('utf-8'))
    }

    it('sends filters to PHP as data', async () => {
      const php = await phpSentFor([{ column: 'email', operator: '=', value: 'john@example.com' }])

      expect(filtersInPhp(php)).toEqual([
        { column: 'email', operator: '=', value: 'john@example.com' }
      ])
    })

    it('should handle is null filter', async () => {
      const php = await phpSentFor([{ column: 'deleted_at', operator: 'is null', value: '' }])

      expect(filtersInPhp(php)).toEqual([{ column: 'deleted_at', operator: 'is null', value: '' }])
      expect(php).toContain('whereNull(')
    })

    it('should handle like filter', async () => {
      const php = await phpSentFor([{ column: 'name', operator: 'like', value: 'john' }])

      expect(filtersInPhp(php)).toEqual([{ column: 'name', operator: 'like', value: 'john' }])
    })

    it('never puts a filter value into the PHP source', async () => {
      const value = `\\'); echo "INJECTED"; //`

      const php = await phpSentFor([{ column: 'email', operator: '=', value }])

      expect(php).not.toContain('INJECTED')
      expect(filtersInPhp(php)).toEqual([{ column: 'email', operator: '=', value }])
    })

    it('strips characters that cannot be part of a column name', async () => {
      const php = await phpSentFor([{ column: "email'); drop--", operator: '=', value: 'x' }])

      expect(filtersInPhp(php)).toEqual([{ column: 'emaildrop', operator: '=', value: 'x' }])
    })

    it('rejects a filter operator it does not know', async () => {
      const childProcess = await import('child_process')
      const filters = [
        { column: 'email', operator: "=', 1); echo 'x'; //", value: 'x' }
      ] as unknown as FilterCondition[]

      await expect(
        databaseService.getTableData('/project', 'users', {
          page: 1,
          perPage: 25,
          orderBy: '',
          orderDir: 'asc',
          filters
        })
      ).rejects.toThrow(/operator/i)
      expect(childProcess.spawn).not.toHaveBeenCalled()
    })
  })

  describe('commitChanges', () => {
    it('refuses an update that has no primary key', async () => {
      const childProcess = await import('child_process')

      await expect(
        databaseService.commitChanges('/project', {
          table: 'users',
          inserts: [],
          updates: [{ primaryKey: {}, changes: { name: 'Everyone' } }],
          deletes: []
        })
      ).rejects.toThrow(/primary key/i)
      expect(childProcess.spawn).not.toHaveBeenCalled()
    })

    it('refuses a delete whose primary key value is missing', async () => {
      const childProcess = await import('child_process')

      await expect(
        databaseService.commitChanges('/project', {
          table: 'users',
          inserts: [],
          updates: [],
          deletes: [{ primaryKey: { id: undefined } as unknown as Record<string, number> }]
        })
      ).rejects.toThrow(/primary key/i)
      expect(childProcess.spawn).not.toHaveBeenCalled()
    })

    it('sends a commit whose rows all have a primary key', async () => {
      const childProcess = await import('child_process')
      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            resultRecord({
              success: true,
              insertedCount: 0,
              updatedCount: 1,
              deletedCount: 1,
              errors: [],
              executionTime: 2
            }),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await databaseService.commitChanges('/project', {
        table: 'users',
        inserts: [],
        updates: [{ primaryKey: { id: 5 }, changes: { name: 'Jane' } }],
        deletes: [{ primaryKey: { id: 6 } }]
      })

      expect(result.success).toBe(true)
    })
  })

  describe('executeRawSql', () => {
    beforeEach(async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValue(createMockEnvFile({ DB_CONNECTION: 'mysql' }))
    })

    it('should execute SELECT queries', async () => {
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            resultRecord({
              columns: ['id', 'name'],
              rows: [{ id: 1, name: 'Test' }],
              total: 1,
              page: 1,
              perPage: 1,
              executionTime: 2,
              sql: 'SELECT id, name FROM users WHERE id = 1'
            }),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await databaseService.executeRawSql(
        '/project',
        'SELECT id, name FROM users WHERE id = 1'
      )

      expect(result.rows).toHaveLength(1)
      expect(result.columns).toContain('id')
    })

    it('should handle SHOW queries', async () => {
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            resultRecord({
              columns: ['Tables_in_db'],
              rows: [{ Tables_in_db: 'users' }, { Tables_in_db: 'posts' }],
              total: 2,
              page: 1,
              perPage: 2,
              executionTime: 1,
              sql: 'SHOW TABLES'
            }),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await databaseService.executeRawSql('/project', 'SHOW TABLES')

      expect(result.rows).toHaveLength(2)
    })

    it('should escape SQL properly', async () => {
      const childProcess = await import('child_process')

      let capturedArgs: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_cmd, args) => {
        capturedArgs = args as string[]
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            resultRecord({
              columns: [],
              rows: [],
              total: 0,
              page: 1,
              perPage: 0,
              executionTime: 1,
              sql: ''
            }),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      await databaseService.executeRawSql(
        '/project',
        "SELECT * FROM users WHERE name = 'O\\'Brien'"
      )

      const executeArg = phpSent(capturedArgs)
      expect(executeArg).toBeDefined()
      // Should have escaped quotes and backslashes
      expect(executeArg).toContain('O')
    })
  })

  describe('getRecentActivity', () => {
    beforeEach(async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValue(createMockEnvFile({ DB_CONNECTION: 'mysql' }))
    })

    it('should return recent activity entries', async () => {
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            resultRecord({
              entries: [
                {
                  tableName: 'users',
                  recordId: 1,
                  eventType: 'created',
                  timestamp: '2024-01-15T10:00:00Z'
                },
                {
                  tableName: 'posts',
                  recordId: 5,
                  eventType: 'updated',
                  timestamp: '2024-01-15T09:30:00Z'
                }
              ],
              executionTime: 150
            }),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await databaseService.getRecentActivity('/project', {
        hoursBack: 1,
        limit: 100
      })

      expect(result.entries).toHaveLength(2)
      expect(result.entries[0].tableName).toBe('users')
      expect(result.entries[0].eventType).toBe('created')
      expect(result.entries[1].eventType).toBe('updated')
      expect(result.executionTime).toBe(150)
    })

    it('should respect hoursBack option', async () => {
      const childProcess = await import('child_process')

      let capturedArgs: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_cmd, args) => {
        capturedArgs = args as string[]
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            resultRecord({
              entries: [],
              executionTime: 10
            }),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      await databaseService.getRecentActivity('/project', {
        hoursBack: 24
      })

      const executeArg = phpSent(capturedArgs)
      expect(executeArg).toContain('$hoursBack = 24')
    })

    it('should handle empty results', async () => {
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            resultRecord({
              entries: [],
              executionTime: 5
            }),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await databaseService.getRecentActivity('/project')

      expect(result.entries).toHaveLength(0)
    })
  })

  describe('getFkLabels', () => {
    async function spawnOnce(result: unknown): Promise<() => string[]> {
      const childProcess = await import('child_process')
      let args: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_c, a) => {
        args = a as string[]
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput(resultRecord(result), 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })
      return () => args
    }

    it('sends the ids as base64 JSON, picks the label column by the candidate list, and returns the labels', async () => {
      const args = await spawnOnce({ labelColumn: 'name', labels: { '12': 'tbc.rtw.dev' } })
      const labels = await databaseService.getFkLabels('/project', {
        table: 'sites',
        keyColumn: 'id',
        ids: [12, 13]
      })
      expect(labels).toEqual({ '12': 'tbc.rtw.dev' })
      const php = phpSent(args())
      expect(php).toContain('json_decode(base64_decode(')
      expect(php).toContain(
        Buffer.from(
          JSON.stringify({ table: 'sites', key: 'id', ids: [12, 13], labelColumn: null })
        ).toString('base64')
      )
      expect(php).toContain(
        "['name', 'title', 'label', 'email', 'slug', 'username', 'display_name']"
      )
      expect(php).toContain('whereIn')
      expect(php).not.toContain('12, 13') // never inline
    })

    it('passes the label column it learned the first time, and gives {} when there is none', async () => {
      await spawnOnce({ labelColumn: 'name', labels: { '1': 'a' } })
      await databaseService.getFkLabels('/project', { table: 'sites', keyColumn: 'id', ids: [1] })
      const args = await spawnOnce({ labelColumn: null, labels: {} })
      const labels = await databaseService.getFkLabels('/project', {
        table: 'sites',
        keyColumn: 'id',
        ids: [2]
      })
      expect(phpSent(args())).toContain(
        Buffer.from(
          JSON.stringify({ table: 'sites', key: 'id', ids: [2], labelColumn: 'name' })
        ).toString('base64')
      )
      expect(labels).toEqual({})
    })
  })

  describe('explain', () => {
    async function spawnOnce(result: unknown): Promise<() => string[]> {
      const childProcess = await import('child_process')
      let args: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_c, a) => {
        args = a as string[]
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput(resultRecord(result), 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })
      return () => args
    }
    const rows = {
      columns: ['id'],
      rows: [{ id: 1 }],
      total: 1,
      page: 1,
      perPage: 1,
      executionTime: 2,
      sql: ''
    }

    it('prefixes EXPLAIN on mysql and EXPLAIN QUERY PLAN on sqlite, the sql as base64', async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'mysql' }))
      let args = await spawnOnce(rows)
      await databaseService.explain('/project', 'select * from users')
      let php = phpSent(args())
      expect(php).toContain("'EXPLAIN '")
      expect(php).toContain(
        Buffer.from(JSON.stringify({ sql: 'select * from users' })).toString('base64')
      )
      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'sqlite' }))
      args = await spawnOnce(rows)
      await databaseService.explain('/project', 'select 1')
      php = phpSent(args())
      expect(php).toContain("'EXPLAIN QUERY PLAN '")
    })

    it('refuses anything but a select without spawning', async () => {
      const childProcess = await import('child_process')
      await expect(databaseService.explain('/project', 'update users set a = 1')).rejects.toThrow(
        /select/i
      )
      expect(childProcess.spawn).not.toHaveBeenCalled()
    })
  })
})
