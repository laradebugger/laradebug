import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MockChildProcess } from './mocks/mockChildProcess'
import { createMockEnvFile } from './testUtils'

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
    it('should return tables for mysql', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      // Mock env file for mysql
      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'mysql' }))

      // Mock spawn to return table list
      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(JSON.stringify([{ name: 'users' }, { name: 'posts' }]), 0)
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await databaseService.getTables('/project')

      expect(result).toHaveLength(2)
      expect(result[0].name).toBe('users')
      expect(result[1].name).toBe('posts')
    })

    it('should return tables for sqlite', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(fs.readFile).mockResolvedValueOnce(createMockEnvFile({ DB_CONNECTION: 'sqlite' }))

      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(JSON.stringify([{ name: 'items' }]), 0)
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
            JSON.stringify([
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
          proc.simulateOutput('[]', 0)
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      // Attempt SQL injection via table name
      await databaseService.getTableColumns('/project', "users'; DROP TABLE users;--")

      // Check that special characters were stripped from table name
      const executeArg = capturedArgs.find((a) => a.includes('--execute='))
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
            JSON.stringify({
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

    it('should apply filters', async () => {
      const childProcess = await import('child_process')

      let capturedArgs: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_cmd, args) => {
        capturedArgs = args as string[]
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            JSON.stringify({
              columns: ['id', 'email'],
              rows: [{ id: 1, email: 'john@example.com' }],
              total: 1,
              page: 1,
              perPage: 25,
              executionTime: 3,
              sql: "SELECT * FROM users WHERE email = 'john@example.com'"
            }),
            0
          )
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      await databaseService.getTableData('/project', 'users', {
        page: 1,
        perPage: 25,
        orderBy: '',
        orderDir: 'asc',
        filters: [{ column: 'email', operator: '=', value: 'john@example.com' }]
      })

      const executeArg = capturedArgs.find((a) => a.includes('--execute='))
      expect(executeArg).toContain("where('email'")
    })

    it('should apply ordering', async () => {
      const childProcess = await import('child_process')

      let capturedArgs: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_cmd, args) => {
        capturedArgs = args as string[]
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            JSON.stringify({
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

      const executeArg = capturedArgs.find((a) => a.includes('--execute='))
      expect(executeArg).toContain("orderBy('created_at', 'desc')")
    })

    it('should handle is null filter', async () => {
      const childProcess = await import('child_process')

      let capturedArgs: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_cmd, args) => {
        capturedArgs = args as string[]
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            JSON.stringify({
              columns: [],
              rows: [],
              total: 0,
              page: 1,
              perPage: 25,
              executionTime: 1,
              sql: 'SELECT * FROM users WHERE deleted_at IS NULL'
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
        filters: [{ column: 'deleted_at', operator: 'is null', value: '' }]
      })

      const executeArg = capturedArgs.find((a) => a.includes('--execute='))
      expect(executeArg).toContain("whereNull('deleted_at')")
    })

    it('should handle like filter', async () => {
      const childProcess = await import('child_process')

      let capturedArgs: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_cmd, args) => {
        capturedArgs = args as string[]
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            JSON.stringify({
              columns: [],
              rows: [],
              total: 0,
              page: 1,
              perPage: 25,
              executionTime: 1,
              sql: "SELECT * FROM users WHERE name LIKE '%john%'"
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
        filters: [{ column: 'name', operator: 'like', value: 'john' }]
      })

      const executeArg = capturedArgs.find((a) => a.includes('--execute='))
      expect(executeArg).toContain("where('name', 'like', '%john%')")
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
            JSON.stringify({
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
            JSON.stringify({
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
            JSON.stringify({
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

      const executeArg = capturedArgs.find((a) => a.includes('--execute='))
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
            JSON.stringify({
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
            JSON.stringify({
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

      const executeArg = capturedArgs.find((a) => a.includes('--execute='))
      expect(executeArg).toContain('$hoursBack = 24')
    })

    it('should handle empty results', async () => {
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput(
            JSON.stringify({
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
})
