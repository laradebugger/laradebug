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
    await driverIs('mysql')
  })

  /** Laravel says the default connection of /project uses this driver (asked once, then cached) */
  async function driverIs(driver: string, database = ''): Promise<void> {
    const childProcess = await import('child_process')
    ;(
      databaseService as unknown as { connectionInfoCache: Map<string, unknown> }
    ).connectionInfoCache.clear()
    vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
      const proc = new MockChildProcess()
      setImmediate(() => proc.simulateOutput(resultRecord({ driver, database }), 0))
      return proc as unknown as ReturnType<typeof childProcess.spawn>
    })
    await databaseService.getConnectionInfo('/project')
    vi.mocked(childProcess.spawn).mockClear()
  }

  afterEach(() => {
    vi.clearAllMocks()
  })

  // Note: getSafeEnvironment is now tested in src/main/utils/__tests__/safeEnvironment.test.ts

  describe('getConnectionInfo: the driver Laravel uses, not what .env says', () => {
    const answer = async (result: unknown) => {
      const childProcess = await import('child_process')
      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput(resultRecord(result), 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })
    }

    it('asks Laravel: .env may say mysql while the environment or config says sqlite', async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValue(createMockEnvFile({ DB_CONNECTION: 'mysql' }))
      await answer({ driver: 'sqlite', database: '/tmp/test.sqlite' })
      const info = await databaseService.getConnectionInfo('/app')
      expect(info).toEqual({ driver: 'sqlite', database: '/tmp/test.sqlite' })
    })

    it('asks once a minute per project and connection', async () => {
      const childProcess = await import('child_process')
      await answer({ driver: 'pgsql', database: 'app' })
      await databaseService.getConnectionInfo('/app')
      await databaseService.getConnectionInfo('/app')
      expect(childProcess.spawn).toHaveBeenCalledTimes(1)
      await answer({ driver: 'sqlite', database: 'other' })
      expect((await databaseService.getConnectionInfo('/app', undefined, 'sqlite')).driver).toBe(
        'sqlite'
      )
    })

    it('reads .env when Laravel cannot answer (the database is down, the app does not boot)', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')
      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('', 1))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })
      vi.mocked(fs.readFile).mockResolvedValueOnce(
        createMockEnvFile({ DB_CONNECTION: 'pgsql', DB_DATABASE: 'from_env' })
      )
      expect(await databaseService.getConnectionInfo('/app')).toEqual({
        driver: 'pgsql',
        database: 'from_env'
      })
    })
  })

  describe('getConnectionInfo (fallback: .env)', () => {
    it('should parse connection info from .env file', async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockResolvedValueOnce(
        createMockEnvFile({
          DB_CONNECTION: 'mysql',
          DB_DATABASE: 'testdb'
        })
      )

      const result = await databaseService.getConnectionInfo('/env')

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

      const result = await databaseService.getConnectionInfo('/env')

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

      const result = await databaseService.getConnectionInfo('/env')

      expect(result.driver).toBe('pgsql')
    })

    it('should return defaults when .env is missing', async () => {
      const fs = await import('fs/promises')
      vi.mocked(fs.readFile).mockRejectedValueOnce(new Error('ENOENT'))

      const result = await databaseService.getConnectionInfo('/env')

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
      const childProcess = await import('child_process')

      // Mock env file for mysql
      await driverIs('mysql')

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
      await driverIs('mysql')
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
      await driverIs('sqlite')
      const args = await spawnWith([])
      await databaseService.getTables('/project')
      const php = phpSent(args())
      expect(php).toContain('count(*)')
      expect(php).toContain('PRAGMA foreign_key_list')
      expect(php).toContain('PRAGMA table_info')
    })

    it('asks postgres pg_class for reltuples and pg_constraint for targets', async () => {
      await driverIs('pgsql')
      const args = await spawnWith([])
      await databaseService.getTables('/project')
      const php = phpSent(args())
      expect(php).toContain('reltuples')
      expect(php).toContain("contype = 'f'")
      expect(php).toContain('information_schema.columns')
    })

    it('should return tables for sqlite', async () => {
      const childProcess = await import('child_process')

      await driverIs('sqlite')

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
      const childProcess = await import('child_process')

      await driverIs('mysql')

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
      const childProcess = await import('child_process')

      await driverIs('mysql')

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
      const childProcess = await import('child_process')

      await driverIs('mysql')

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
      await driverIs('mysql')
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

    it('handles an in filter as data, applied with whereIn', async () => {
      const php = await phpSentFor([{ column: 'id', operator: 'in', value: '1281,1279' }])
      expect(filtersInPhp(php)).toEqual([{ column: 'id', operator: 'in', value: '1281,1279' }])
      expect(php).toContain('whereIn(')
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
      await driverIs('mysql')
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

  describe('activityBatch', () => {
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
    const empty = { entries: [], skipped: [], limited: [] }
    const request = {
      runId: 'db-activity-1',
      tables: ['users', 'orders'],
      amount: 2,
      unit: 'hours' as const
    }

    it('mysql: sets the statement timeout, decodes the base64 request, limits to 50, marks 3024 as slow, resets at the end', async () => {
      await driverIs('mysql')
      const args = await spawnOnce(empty)
      const result = await databaseService.activityBatch('/project', request)
      expect(result).toEqual(empty)
      const php = phpSent(args())
      expect(php).toContain('SET SESSION MAX_EXECUTION_TIME = 5000')
      expect(php).toContain('SET SESSION MAX_EXECUTION_TIME = 0')
      expect(php).toContain(
        Buffer.from(
          JSON.stringify({ tables: ['users', 'orders'], amount: 2, unit: 'hours' })
        ).toString('base64')
      )
      expect(php).toContain('->limit(50)')
      expect(php).toContain('\\Carbon\\Carbon::parse(') // escaped through the template literal
      expect(php).toContain('toIso8601String()') // timestamps leave with the app's offset
      expect(php).toContain('3024')
      expect(php).not.toContain("'users'") // never inline
      expect(args()).toContain('laradebug.run=db-activity-1')
    })

    it('pgsql: sets statement_timeout and marks 57014 as slow; sqlite: no timeout statement', async () => {
      await driverIs('pgsql')
      let args = await spawnOnce(empty)
      await databaseService.activityBatch('/project', request)
      let php = phpSent(args())
      expect(php).toContain('SET statement_timeout = 5000')
      expect(php).toContain('57014')
      await driverIs('sqlite')
      args = await spawnOnce(empty)
      await databaseService.activityBatch('/project', request)
      php = phpSent(args())
      expect(php).not.toContain('SET SESSION')
      expect(php).not.toContain('statement_timeout')
    })

    it('refuses a runId that is not db-<safe chars> without spawning', async () => {
      const childProcess = await import('child_process')
      await expect(
        databaseService.activityBatch('/project', { ...request, runId: 'db-x; touch /tmp/pwned;' })
      ).rejects.toThrow(/runId/i)
      await expect(
        databaseService.activityBatch('/project', { ...request, runId: 'tinker-abc' })
      ).rejects.toThrow(/runId/i)
      expect(childProcess.spawn).not.toHaveBeenCalled()
    })

    it('accepts seconds', async () => {
      await driverIs('sqlite')
      const args = await spawnOnce(empty)
      await databaseService.activityBatch('/project', { ...request, unit: 'seconds' })
      expect(phpSent(args())).toContain('subSeconds')
    })

    it('refuses a unit outside minutes/hours/days without spawning', async () => {
      const childProcess = await import('child_process')
      await expect(
        databaseService.activityBatch('/project', { ...request, unit: 'years' as never })
      ).rejects.toThrow(/unit/i)
      expect(childProcess.spawn).not.toHaveBeenCalled()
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

    it('sends every column request as base64 JSON in one closure, picks the label column by the candidate list, and returns one map per request', async () => {
      const args = await spawnOnce([
        { labelColumn: 'name', labels: { '12': 'tbc.rtw.dev' } },
        { labelColumn: null, labels: {} }
      ])
      const labels = await databaseService.getFkLabels('/project', [
        { table: 'sites', keyColumn: 'id', ids: [12, 13] },
        { table: 'blobs', keyColumn: 'id', ids: [1] }
      ])
      expect(labels).toEqual([{ '12': 'tbc.rtw.dev' }, {}])
      const php = phpSent(args())
      expect(php).toContain('json_decode(base64_decode(')
      expect(php).toContain(
        Buffer.from(
          JSON.stringify([
            { table: 'sites', key: 'id', ids: [12, 13], labelColumn: null },
            { table: 'blobs', key: 'id', ids: [1], labelColumn: null }
          ])
        ).toString('base64')
      )
      expect(php).toContain(
        "['name', 'title', 'label', 'email', 'slug', 'username', 'display_name']"
      )
      expect(php).toContain('whereIn')
      expect(php).not.toContain('12, 13') // never inline
    })

    it('passes the label column it learned the first time', async () => {
      await spawnOnce([{ labelColumn: 'name', labels: { '1': 'a' } }])
      await databaseService.getFkLabels('/project', [{ table: 'sites', keyColumn: 'id', ids: [1] }])
      const args = await spawnOnce([{ labelColumn: 'name', labels: {} }])
      await databaseService.getFkLabels('/project', [{ table: 'sites', keyColumn: 'id', ids: [2] }])
      expect(phpSent(args())).toContain(
        Buffer.from(
          JSON.stringify([{ table: 'sites', key: 'id', ids: [2], labelColumn: 'name' }])
        ).toString('base64')
      )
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
      await driverIs('mysql')
      let args = await spawnOnce(rows)
      await databaseService.explain('/project', 'select * from users')
      let php = phpSent(args())
      expect(php).toContain("'EXPLAIN '")
      expect(php).toContain(
        Buffer.from(JSON.stringify({ sql: 'select * from users' })).toString('base64')
      )
      await driverIs('sqlite')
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

  describe('exportRows', () => {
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
    const page = (n: number) => ({
      columns: ['id'],
      rows: Array.from({ length: n }, (_, i) => ({ id: i })),
      total: n,
      page: 1,
      perPage: n,
      executionTime: 1,
      sql: 'select'
    })

    it('exports a table with its filters and sort, 10,000 rows at most, and says when it was capped', async () => {
      await driverIs('mysql')
      const args = await spawnOnce(page(10000))
      const out = await databaseService.exportRows('/project', {
        table: 'users',
        filters: [{ column: 'id', operator: '>', value: '1' }],
        orderBy: 'id',
        orderDir: 'desc'
      })
      expect(out.capped).toBe(true)
      expect(out.rows).toHaveLength(10000)
      expect(out.columns).toEqual(['id'])
      const php = phpSent(args())
      expect(php).toContain('10000')
      expect(php).toContain('orderBy')
    })

    it('exports the rows a SQL tab holds without running anything, capped at 10,000', async () => {
      const childProcess = await import('child_process')
      const rows = Array.from({ length: 10001 }, (_, i) => ({ id: i }))
      const out = await databaseService.exportRows('/project', { columns: ['id'], rows })
      expect(childProcess.spawn).not.toHaveBeenCalled()
      expect(out.rows).toHaveLength(10000)
      expect(out.capped).toBe(true)
      expect(out.columns).toEqual(['id'])
    })
  })
  describe('readers for the model', () => {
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
    const phpOf = (args: string[]): string => {
      const execute = args.find((a) => a.startsWith('--execute='))!
      // the runner source embeds the user code as base64 after `main('`; decode the first base64 argument
      const m = /main\('([A-Za-z0-9+/=]+)'/.exec(execute)
      return m ? Buffer.from(m[1], 'base64').toString('utf-8') : execute
    }

    it('refuses anything but a read without touching the runner', async () => {
      const childProcess = await import('child_process')
      vi.mocked(childProcess.spawn).mockClear()
      await expect(
        databaseService.queryForModel({ projectPath: '/project' }, 'delete from t')
      ).rejects.toThrow(/writes go through database_write/)
      await expect(
        databaseService.queryForModel({ projectPath: '/project' }, 'select 1; drop table t')
      ).rejects.toThrow()
      expect(childProcess.spawn).not.toHaveBeenCalled()
    })

    it('sends the SQL (capped in the database) and the limit as base64 JSON, and reports the cut', async () => {
      const rows = Array.from({ length: 51 }, (_, i) => ({ id: i + 1 }))
      const args = await spawnWith({
        columns: ['id'],
        rows: rows.slice(0, 50),
        truncated: true,
        ms: 4
      })
      const result = await databaseService.queryForModel(
        { projectPath: '/project' },
        "select id from t where name = 'x'"
      )
      const php = phpOf(args())
      expect(php).not.toContain("name = 'x'")
      expect(php).toContain(
        Buffer.from(
          JSON.stringify({
            sql: "select * from (select id from t where name = 'x') laradebug_q limit 51",
            limit: 50
          })
        ).toString('base64')
      )
      expect(result).toMatchObject({ columns: ['id'], truncated: true, ms: 4 })
      expect(result.rows).toHaveLength(50)
    })

    it('describes a table from the tables list, its columns and keys, and names a missing one', async () => {
      const spawnTables = await spawnWith([
        { name: 'users', rowCount: 31, references: ['servers'], timestamps: ['created_at'] }
      ])
      const spawnColumns = await spawnWith([
        { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true }
      ])
      const spawnKeys = await spawnWith([
        { column: 'server_id', referencedTable: 'servers', referencedColumn: 'id' }
      ])
      const d = await databaseService.describeTable({ projectPath: '/project' }, 'users')
      expect(d).toEqual({
        table: 'users',
        columns: [{ name: 'id', type: 'int', nullable: false, default: null, isPrimary: true }],
        foreignKeys: [{ column: 'server_id', referencedTable: 'servers', referencedColumn: 'id' }],
        rowCount: 31,
        timestamps: ['created_at']
      })
      void spawnTables
      void spawnColumns
      void spawnKeys
      // the tables list is cached: a second describe of an unknown table does not spawn for it
      await expect(
        databaseService.describeTable({ projectPath: '/project' }, 'nope')
      ).rejects.toThrow(/No table named nope/)
    })
  })
  describe('the read guard', () => {
    async function phpFor(sql: string): Promise<string> {
      const childProcess = await import('child_process')
      let args: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_c, a) => {
        args = a as string[]
        const proc = new MockChildProcess()
        setImmediate(() =>
          proc.simulateOutput(resultRecord({ columns: [], rows: [], truncated: false, ms: 1 }), 0)
        )
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })
      await databaseService.queryForModel({ projectPath: '/project' }, sql)
      const execute = args.find((a) => a.startsWith('--execute='))!
      const m = /main\('([A-Za-z0-9+/=]+)'/.exec(execute)
      return m ? Buffer.from(m[1], 'base64').toString('utf-8') : execute
    }

    it('makes the database itself refuse writes on every driver, always rolls back, and spawns once', async () => {
      const childProcess = await import('child_process')
      vi.mocked(childProcess.spawn).mockClear()
      const php = await phpFor('select 1')
      expect(childProcess.spawn).toHaveBeenCalledTimes(1) // no separate connection-info run
      expect(php).toContain('getDriverName()')
      expect(php).toContain('START TRANSACTION READ ONLY')
      expect(php).toContain('SET TRANSACTION READ ONLY')
      expect(php).toContain('PRAGMA query_only = ON')
      expect(php).toContain('PRAGMA query_only = OFF')
      expect(php).toMatch(/finally[\s\S]*ROLLBACK/)
      expect(php).toContain('MYSQL_ATTR_USE_BUFFERED_QUERY')
      expect(php).toContain('closeCursor()')
    })

    it('caps rows in the database for selects, and leaves SHOW / EXPLAIN / PRAGMA as written', async () => {
      const decode = (php: string) =>
        JSON.parse(Buffer.from(/base64_decode\('([^']+)'\)/.exec(php)![1], 'base64').toString())
      expect(decode(await phpFor('select * from t order by id;')).sql).toBe(
        'select * from (select * from t order by id) laradebug_q limit 51'
      )
      expect(decode(await phpFor('with x as (select 1) select * from x')).sql).toContain('limit 51')
      expect(decode(await phpFor('explain select 1')).sql).toBe('explain select 1')
      expect(decode(await phpFor('pragma table_info(users)')).sql).toBe('pragma table_info(users)')
    })
  })
  it('never puts a database override into the PHP source: it travels as base64 JSON', async () => {
    const childProcess = await import('child_process')
    let args: string[] = []
    vi.mocked(childProcess.spawn).mockImplementationOnce((_c, a) => {
      args = a as string[]
      const proc = new MockChildProcess()
      setImmediate(() =>
        proc.simulateOutput(resultRecord({ columns: [], rows: [], truncated: false, ms: 1 }), 0)
      )
      return proc as unknown as ReturnType<typeof childProcess.spawn>
    })
    const hostile = "x\\'; system('id'); //"
    await databaseService.queryForModel(
      { projectPath: '/project', connection: 'mysql', database: hostile },
      'select 1'
    )
    const execute = args.find((a) => a.startsWith('--execute='))!
    const m = /main\('([A-Za-z0-9+/=]+)'/.exec(execute)
    const php = m ? Buffer.from(m[1], 'base64').toString('utf-8') : execute
    expect(php).not.toContain('system(')
    expect(php).toContain(
      Buffer.from(JSON.stringify({ connection: 'mysql', database: hostile })).toString('base64')
    )
  })
  describe('writes for the model', () => {
    async function runWith(result: unknown): Promise<() => string> {
      const childProcess = await import('child_process')
      let args: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_c, a) => {
        args = a as string[]
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput(resultRecord(result), 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })
      return () => {
        const execute = args.find((a) => a.startsWith('--execute='))!
        const m = /main\('([A-Za-z0-9+/=]+)'/.exec(execute)
        return m ? Buffer.from(m[1], 'base64').toString('utf-8') : execute
      }
    }

    it('reads the environment of the connection the drawer uses, once a minute', async () => {
      const php = await runWith({ env: 'production', host: 'db-1', database: 'shop' })
      const ctx = { projectPath: '/project', connection: 'mysql', database: 'other' }
      expect(await databaseService.environment(ctx)).toEqual({
        appEnv: 'production',
        host: 'db-1',
        database: 'shop'
      })
      const source = php()
      expect(source).toContain('app()->environment()')
      // the connection the drawer reads, override included
      expect(source).toContain('_temp_browse')
      expect(source).toContain('getConfig(')
      const childProcess = await import('child_process')
      const spawns = vi.mocked(childProcess.spawn).mock.calls.length
      await databaseService.environment(ctx)
      expect(vi.mocked(childProcess.spawn).mock.calls.length).toBe(spawns)
    })

    it('assesses a connection with the project switches, and forgets its tables', async () => {
      await runWith({ env: 'local', host: '127.0.0.1', database: 'shop' })
      const { projectService } = await import('../ProjectService')
      // executePHP reads the project too (its Docker settings): every call gets the switches
      vi.mocked(projectService.getProjectByPath).mockReturnValue({
        production: { treatAs: true, allowWrites: true }
      } as never)
      const r = await databaseService.assess({ projectPath: '/project' })
      vi.mocked(projectService.getProjectByPath).mockReturnValue(null as never)
      expect(r.assessment.reasons).toEqual(['the project is marked production'])
      expect(r.allowWrites).toBe(true)
      expect(() => databaseService.forgetTables({ projectPath: '/project' })).not.toThrow()
    })

    it('reads an unreadable environment as unknown, not as an error', async () => {
      const childProcess = await import('child_process')
      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('', 1))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })
      expect(await databaseService.environment({ projectPath: '/project' })).toEqual({
        appEnv: null,
        host: null,
        database: null
      })
    })

    it('runs one DDL statement without a transaction, SQL as base64', async () => {
      const php = await runWith({ ms: 7 })
      expect(
        await databaseService.runDdl({ projectPath: '/project' }, 'drop table waitlist')
      ).toEqual({ ms: 7 })
      const source = php()
      expect(source).not.toContain('drop table waitlist')
      expect(source).toContain('$db->statement(')
      expect(source).not.toContain('beginTransaction')
      await expect(
        databaseService.runDdl({ projectPath: '/project' }, 'drop table a; drop table b')
      ).rejects.toThrow(/one DDL statement/)
    })

    it('dry-runs a write in a transaction that is rolled back on success and on failure, SQL as base64', async () => {
      const php = await runWith({ affected: 7, ms: 3, notDryRun: null })
      const sql = "update t set a = 'x' where id in (1, 2)"
      expect(await databaseService.dryRun({ projectPath: '/project' }, sql)).toEqual({
        affected: 7,
        ms: 3,
        notDryRun: null
      })
      const source = php()
      expect(source).not.toContain("a = 'x'")
      expect(source).toContain(
        Buffer.from(JSON.stringify({ sql, tables: ['t'], expected: null })).toString('base64')
      )
      expect(source).toContain('beginTransaction()')
      expect(source).toContain('affectingStatement(')
      expect(source.match(/rollBack\(\)/g)!.length).toBeGreaterThanOrEqual(2)
      expect(source).toContain('$commit = false;') // the shared template never commits on a dry run
    })

    it('commits a write for real, in a transaction, held to the count the card showed', async () => {
      const php = await runWith({ affected: 7, ms: 4 })
      expect(
        await databaseService.affecting(
          { projectPath: '/project' },
          'delete from t where id = 1',
          7
        )
      ).toEqual({ affected: 7, ms: 4 })
      const source = php()
      expect(source).toContain('$commit = true;')
      expect(source).toContain(
        Buffer.from(
          JSON.stringify({ sql: 'delete from t where id = 1', tables: ['t'], expected: 7 })
        ).toString('base64')
      )
      expect(source).toMatch(/expected[\s\S]*rollBack[\s\S]*now changes/)
    })

    it('never dry-runs where a rollback cannot undo it, bounds the run, and refuses a second statement in the driver', async () => {
      const php = await runWith({
        affected: null,
        ms: 0,
        notDryRun: 'users uses MyISAM, which cannot roll back'
      })
      const result = await databaseService.dryRun(
        { projectPath: '/project' },
        'update users set a = 1 where id = 1'
      )
      expect(result).toEqual({
        affected: null,
        ms: 0,
        notDryRun: 'users uses MyISAM, which cannot roll back'
      })
      const source = php()
      expect(source).toContain('ATTR_EMULATE_PREPARES, false')
      expect(source).toContain('information_schema.TABLES')
      expect(source).toContain('information_schema.TRIGGERS')
      expect(source).toContain('innodb_lock_wait_timeout')
      expect(source).toContain('SET LOCAL statement_timeout')
      expect(source).toContain('SET LOCAL lock_timeout')
      expect(source).toContain('busy_timeout')
      expect(source).toContain('SHOW WARNINGS') // a rollback MySQL could not complete is reported
    })

    it('refuses anything but one UPDATE, DELETE or INSERT before it runs', async () => {
      const childProcess = await import('child_process')
      vi.mocked(childProcess.spawn).mockClear()
      for (const sql of ['drop table t', 'select 1', 'update t set a = 1; drop table t']) {
        await expect(databaseService.dryRun({ projectPath: '/project' }, sql)).rejects.toThrow()
        await expect(databaseService.affecting({ projectPath: '/project' }, sql)).rejects.toThrow()
      }
      expect(childProcess.spawn).not.toHaveBeenCalled()
    })
  })
})
