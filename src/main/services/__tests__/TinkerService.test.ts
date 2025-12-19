import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createMockSpawn } from './mocks/mockChildProcess'
import type { DockerSettings } from '../../../shared/types'

// Mock child_process
vi.mock('child_process', () => ({
  spawn: vi.fn()
}))

// Mock safeEnvironment utility
vi.mock('../../utils/safeEnvironment', () => ({
  getSafeEnvironment: vi.fn(() => ({
    PATH: '/usr/bin',
    HOME: '/home/user',
    USER: 'testuser'
  }))
}))

// Mock dependencies
vi.mock('../SettingsService', () => ({
  settingsService: {
    get: vi.fn((key: string) => {
      if (key === 'defaultTimeout') return 30000
      return null
    }),
    getAll: vi.fn(() => ({ defaultTimeout: 30000 }))
  }
}))

vi.mock('../ProjectService', () => ({
  projectService: {
    getProjectByPath: vi.fn()
  }
}))

vi.mock('../../../shared/validation', () => ({
  validateProjectPath: vi.fn()
}))

describe('TinkerService', () => {
  let TinkerService: typeof import('../TinkerService').TinkerService
  let spawn: ReturnType<typeof createMockSpawn>['spawn']
  let getLastProcess: ReturnType<typeof createMockSpawn>['getLastProcess']

  beforeEach(async () => {
    vi.resetModules()

    // Create fresh mock spawn
    const mockSpawn = createMockSpawn()
    spawn = mockSpawn.spawn
    getLastProcess = mockSpawn.getLastProcess

    // Update the mock
    const childProcess = await import('child_process')
    vi.mocked(childProcess.spawn).mockImplementation(spawn as typeof childProcess.spawn)

    // Import fresh TinkerService
    const module = await import('../TinkerService')
    TinkerService = module.TinkerService
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  // Note: getSafeEnvironment is now tested in src/main/utils/__tests__/safeEnvironment.test.ts

  describe('validateDockerSettings', () => {
    let service: InstanceType<typeof TinkerService>
    let validateMethod: (projectPath: string, settings?: DockerSettings) => void

    beforeEach(() => {
      service = new TinkerService()
      validateMethod = (service as unknown as { validateDockerSettings: typeof validateMethod }).validateDockerSettings.bind(service)
    })

    it('should skip validation for local execution mode', () => {
      expect(() => validateMethod('/project', { executionMode: 'local' })).not.toThrow()
      expect(() => validateMethod('/project', undefined)).not.toThrow()
    })

    it('should reject compose path outside project directory', () => {
      expect(() =>
        validateMethod('/project', {
          executionMode: 'docker-compose',
          composePath: '../outside/docker-compose.yml'
        })
      ).toThrow('Compose file path must be within project directory')
    })

    it('should reject absolute compose path', () => {
      expect(() =>
        validateMethod('/project', {
          executionMode: 'docker-compose',
          composePath: '/etc/docker-compose.yml'
        })
      ).toThrow('Compose file path must be within project directory')
    })

    it('should accept valid compose path within project', () => {
      expect(() =>
        validateMethod('/project', {
          executionMode: 'docker-compose',
          composePath: 'docker/docker-compose.yml'
        })
      ).not.toThrow()
    })

    it('should reject invalid container names', () => {
      const invalidNames = [
        '-invalid',
        'in valid',
        'in;ject',
        'container`name',
        'con$tainer'
      ]

      for (const name of invalidNames) {
        expect(() =>
          validateMethod('/project', {
            executionMode: 'docker',
            containerName: name
          })
        ).toThrow('Invalid container name')
      }
    })

    it('should accept valid container names', () => {
      const validNames = ['app', 'my-app', 'app_v1', 'app.test', 'App123']

      for (const name of validNames) {
        expect(() =>
          validateMethod('/project', {
            executionMode: 'docker',
            containerName: name
          })
        ).not.toThrow()
      }
    })

    it('should reject invalid service names', () => {
      expect(() =>
        validateMethod('/project', {
          executionMode: 'docker-compose',
          composeService: 'service;rm -rf'
        })
      ).toThrow('Invalid service name')
    })

    it('should reject PHP path with shell metacharacters', () => {
      const dangerousPaths = [
        'php;whoami',
        'php|cat /etc/passwd',
        'php`id`',
        'php$PATH',
        'php&echo bad'
      ]

      for (const phpPath of dangerousPaths) {
        expect(() =>
          validateMethod('/project', {
            executionMode: 'docker',
            containerName: 'app',
            phpPath
          })
        ).toThrow('Invalid PHP path')
      }
    })

    it('should reject relative work directory', () => {
      expect(() =>
        validateMethod('/project', {
          executionMode: 'docker',
          containerName: 'app',
          workDir: 'relative/path'
        })
      ).toThrow('Invalid work directory: must be an absolute path')
    })

    it('should accept valid work directory', () => {
      expect(() =>
        validateMethod('/project', {
          executionMode: 'docker',
          containerName: 'app',
          workDir: '/var/www/html'
        })
      ).not.toThrow()
    })
  })

  describe('buildTinkerCommand', () => {
    let service: InstanceType<typeof TinkerService>
    let buildMethod: (
      projectPath: string,
      code: string,
      dockerSettings?: DockerSettings,
      env?: NodeJS.ProcessEnv
    ) => { command: string; args: string[]; options: { env: NodeJS.ProcessEnv; cwd?: string } }

    beforeEach(() => {
      service = new TinkerService()
      buildMethod = (service as unknown as { buildTinkerCommand: typeof buildMethod }).buildTinkerCommand.bind(service)
    })

    it('should build local PHP command by default', () => {
      const result = buildMethod('/project', 'echo "test"')

      expect(result.command).toBe('php')
      expect(result.args).toEqual(['artisan', 'tinker', '--execute=echo "test"'])
      expect(result.options.cwd).toBe('/project')
    })

    it('should build Sail command', () => {
      const result = buildMethod('/project', 'echo "test"', {
        executionMode: 'sail'
      })

      expect(result.command).toBe('./vendor/bin/sail')
      expect(result.args).toEqual(['artisan', 'tinker', '--execute=echo "test"'])
      expect(result.options.cwd).toBe('/project')
    })

    it('should build docker-compose command', () => {
      const result = buildMethod('/project', 'echo "test"', {
        executionMode: 'docker-compose',
        composePath: 'docker-compose.yml',
        composeService: 'app',
        phpPath: 'php',
        workDir: '/var/www/html'
      })

      expect(result.command).toBe('docker')
      expect(result.args).toContain('compose')
      expect(result.args).toContain('-f')
      expect(result.args).toContain('docker-compose.yml')
      expect(result.args).toContain('exec')
      expect(result.args).toContain('-T')
      expect(result.args).toContain('-w')
      expect(result.args).toContain('/var/www/html')
      expect(result.args).toContain('app')
      expect(result.args).toContain('php')
      expect(result.args).toContain('artisan')
      expect(result.args).toContain('tinker')
    })

    it('should build plain docker command', () => {
      const result = buildMethod('/project', 'echo "test"', {
        executionMode: 'docker',
        containerName: 'my-container',
        phpPath: 'php8.2',
        workDir: '/app'
      })

      expect(result.command).toBe('docker')
      expect(result.args).toContain('exec')
      expect(result.args).toContain('-T')
      expect(result.args).toContain('-w')
      expect(result.args).toContain('/app')
      expect(result.args).toContain('my-container')
      expect(result.args).toContain('php8.2')
      expect(result.args).toContain('artisan')
    })

    it('should throw if docker mode without container name', () => {
      expect(() =>
        buildMethod('/project', 'echo "test"', {
          executionMode: 'docker'
        })
      ).toThrow('Container name is required')
    })

    it('should use default values for docker-compose', () => {
      const result = buildMethod('/project', 'echo "test"', {
        executionMode: 'docker-compose'
      })

      expect(result.args).toContain('docker-compose.yml')
      expect(result.args).toContain('app')
      expect(result.args).toContain('/var/www/html')
    })
  })

  describe('prepareCode', () => {
    let service: InstanceType<typeof TinkerService>
    let prepareMethod: (code: string) => string

    beforeEach(() => {
      service = new TinkerService()
      prepareMethod = (service as unknown as { prepareCode: typeof prepareMethod }).prepareCode.bind(service)
    })

    it('should not wrap code with explicit output statements', () => {
      const testCases = [
        'echo "hello"',
        'print "hello"',
        'print_r($arr)',
        'var_dump($var)',
        'dump($var)',
        'dd($var)',
        'ray($data)'
      ]

      for (const code of testCases) {
        expect(prepareMethod(code)).toBe(code)
      }
    })

    it('should wrap simple expressions with dump()', () => {
      const result = prepareMethod('User::all()')
      expect(result).toContain('dump(User::all())')
      expect(result).toContain('Expression 1')
    })

    it('should handle variable assignments', () => {
      const result = prepareMethod('$users = User::all()')
      expect(result).toContain('$users = User::all()')
      expect(result).toContain('dump($users)')
    })

    it('should not wrap control structures', () => {
      const controlStructures = [
        'if ($x) { echo "yes"; }',
        'foreach ($items as $item) { }',
        'for ($i = 0; $i < 10; $i++) { }',
        'while ($x) { }',
        'function test() { }'
      ]

      for (const code of controlStructures) {
        const result = prepareMethod(code)
        expect(result).not.toContain('dump(if')
        expect(result).not.toContain('dump(foreach')
        expect(result).not.toContain('dump(for')
        expect(result).not.toContain('dump(while')
        expect(result).not.toContain('dump(function')
      }
    })

    it('should handle multiple expressions', () => {
      const result = prepareMethod('1 + 1; 2 + 2')
      expect(result).toContain('Expression 1')
      expect(result).toContain('Expression 2')
    })
  })

  describe('splitStatements', () => {
    let service: InstanceType<typeof TinkerService>
    let splitMethod: (code: string) => string[]

    beforeEach(() => {
      service = new TinkerService()
      splitMethod = (service as unknown as { splitStatements: typeof splitMethod }).splitStatements.bind(service)
    })

    it('should split simple statements', () => {
      const result = splitMethod('a; b; c')
      expect(result).toEqual(['a', 'b', 'c'])
    })

    it('should respect strings', () => {
      const result = splitMethod('"a; b"; c')
      expect(result).toEqual(['"a; b"', 'c'])
    })

    it('should respect nested brackets', () => {
      const result = splitMethod('fn(a, b); c')
      expect(result).toEqual(['fn(a, b)', 'c'])
    })

    it('should handle arrays', () => {
      const result = splitMethod('[1, 2, 3]; next')
      expect(result).toEqual(['[1, 2, 3]', 'next'])
    })

    it('should handle line comments', () => {
      const result = splitMethod('a; // comment\nb')
      expect(result.length).toBe(3)
      expect(result[0]).toBe('a')
      expect(result[1]).toContain('//')
      expect(result[2]).toBe('b')
    })
  })

  describe('extractSqlQueries', () => {
    let service: InstanceType<typeof TinkerService>
    let extractMethod: (output: string) => { cleanOutput: string; queries: Array<{ query: string; bindings: unknown[]; time: number }> }

    beforeEach(() => {
      service = new TinkerService()
      extractMethod = (service as unknown as { extractSqlQueries: typeof extractMethod }).extractSqlQueries.bind(service)
    })

    it('should extract SQL queries from output', () => {
      const sqlLog = JSON.stringify([
        { query: 'SELECT * FROM users', bindings: [], time: 5.2 },
        { query: 'SELECT * FROM posts WHERE user_id = ?', bindings: [1], time: 2.1 }
      ])
      const output = `Result output\n___LARADEBUG_SQL_LOG___${sqlLog}___LARADEBUG_SQL_LOG___`

      const result = extractMethod(output)

      expect(result.cleanOutput).toBe('Result output')
      expect(result.queries).toHaveLength(2)
      expect(result.queries[0].query).toBe('SELECT * FROM users')
      expect(result.queries[1].bindings).toEqual([1])
    })

    it('should return empty queries if no SQL log marker', () => {
      const result = extractMethod('plain output')

      expect(result.cleanOutput).toBe('plain output')
      expect(result.queries).toHaveLength(0)
    })

    it('should handle malformed JSON gracefully', () => {
      const output = '___LARADEBUG_SQL_LOG___invalid json___LARADEBUG_SQL_LOG___'
      const result = extractMethod(output)

      expect(result.queries).toHaveLength(0)
    })
  })

  describe('detectOutputFormat', () => {
    let service: InstanceType<typeof TinkerService>
    let detectMethod: (output: string) => string

    beforeEach(() => {
      service = new TinkerService()
      detectMethod = (service as unknown as { detectOutputFormat: typeof detectMethod }).detectOutputFormat.bind(service)
    })

    it('should detect empty output as plain', () => {
      expect(detectMethod('')).toBe('plain')
      expect(detectMethod('   ')).toBe('plain')
    })

    it('should detect JSON', () => {
      expect(detectMethod('{"key": "value"}')).toBe('json')
      expect(detectMethod('[1, 2, 3]')).toBe('json')
    })

    it('should detect PHP dump format', () => {
      expect(detectMethod('App\\Models\\User {#123')).toBe('php-dump')
      expect(detectMethod('array:3 [')).toBe('php-dump')
      expect(detectMethod('^ "string"')).toBe('php-dump')
    })

    it('should detect XML', () => {
      expect(detectMethod('<?xml version="1.0"?><root></root>')).toBe('xml')
    })

    it('should detect HTML', () => {
      expect(detectMethod('<!DOCTYPE html><html></html>')).toBe('html')
      // Note: Simple div/p without html tag is detected as xml
      expect(detectMethod('<html><body><div>content</div></body></html>')).toBe('html')
    })

    it('should detect timeline output as php-dump', () => {
      expect(detectMethod('--- Expression 1: test ---\nvalue')).toBe('php-dump')
    })

    it('should detect SQL-like output', () => {
      expect(detectMethod('SELECT * FROM users')).toBe('sql')
      expect(detectMethod('+----+-------+')).toBe('sql')
    })
  })

  describe('session management', () => {
    let service: InstanceType<typeof TinkerService>

    beforeEach(() => {
      service = new TinkerService()
    })

    it('should create a session', async () => {
      const sessionId = await service.startSession('/project/path')

      expect(sessionId).toBeDefined()
      expect(typeof sessionId).toBe('string')
      expect(service.isSessionActive(sessionId)).toBe(true)
    })

    it('should stop a session', async () => {
      const sessionId = await service.startSession('/project/path')
      await service.stopSession(sessionId)

      expect(service.isSessionActive(sessionId)).toBe(false)
    })

    it('should track multiple sessions', async () => {
      const session1 = await service.startSession('/project1')
      const session2 = await service.startSession('/project2')

      const activeSessions = service.getActiveSessions()
      expect(activeSessions).toContain(session1)
      expect(activeSessions).toContain(session2)
    })

    it('should stop all sessions', async () => {
      await service.startSession('/project1')
      await service.startSession('/project2')

      await service.stopAllSessions()

      expect(service.getActiveSessions()).toHaveLength(0)
    })
  })

  describe('execute', () => {
    let service: InstanceType<typeof TinkerService>

    beforeEach(() => {
      service = new TinkerService()
    })

    it('should return error for non-existent session', async () => {
      const result = await service.execute('non-existent-session', 'code')

      expect(result.success).toBe(false)
      expect(result.error).toBe('Session not found')
    })

    it('should execute code and return result', async () => {
      const sessionId = await service.startSession('/project')

      // Add error listener to prevent unhandled error
      service.on('error', () => {})

      // Get the spawn mock and setup async response
      const childProcess = await import('child_process')
      const mockSpawn = vi.mocked(childProcess.spawn)
      const { MockChildProcess } = await import('./mocks/mockChildProcess')

      // Set up the mock to return a process that completes successfully
      mockSpawn.mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateOutput('= "hello world"', 0)
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await service.execute(sessionId, 'echo "hello world"')

      expect(result.success).toBe(true)
      expect(result.output).toContain('hello world')
      expect(result.executionTime).toBeGreaterThanOrEqual(0)
    }, 10000)

    it('should handle execution errors', async () => {
      const sessionId = await service.startSession('/project')

      // Add error listener to prevent unhandled error
      service.on('error', () => {})

      // Get the spawn mock
      const childProcess = await import('child_process')
      const mockSpawn = vi.mocked(childProcess.spawn)
      const { MockChildProcess } = await import('./mocks/mockChildProcess')

      mockSpawn.mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.simulateError('PHP Fatal error: ...', 1)
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await service.execute(sessionId, 'invalid_code')

      expect(result.success).toBe(false)
      expect(result.error).toContain('PHP Fatal error')
    }, 10000)

    it('should emit output events', async () => {
      const sessionId = await service.startSession('/project')
      const outputs: string[] = []

      // Add listeners to prevent unhandled error
      service.on('output', (sid, output) => {
        if (sid === sessionId) {
          outputs.push(output)
        }
      })
      service.on('error', () => {})

      const childProcess = await import('child_process')
      const mockSpawn = vi.mocked(childProcess.spawn)
      const { MockChildProcess } = await import('./mocks/mockChildProcess')

      mockSpawn.mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => {
          proc.stdout.emitData('line 1\n')
          proc.stdout.emitData('line 2\n')
          proc.simulateOutput('', 0)
        })
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      await service.execute(sessionId, 'code')

      expect(outputs.length).toBeGreaterThan(0)
    }, 10000)
  })

  describe('testConnection', () => {
    let service: InstanceType<typeof TinkerService>

    beforeEach(() => {
      service = new TinkerService()
    })

    it('should return PHP and Laravel versions on success', async () => {
      setImmediate(() => {
        getLastProcess()?.simulateOutput('{"php":"8.2.0","laravel":"10.0.0"}', 0)
      })

      const result = await service.testConnection('/project')

      expect(result.success).toBe(true)
      expect(result.phpVersion).toBe('8.2.0')
      expect(result.laravelVersion).toBe('10.0.0')
    })

    it('should handle connection failure', async () => {
      setImmediate(() => {
        getLastProcess()?.simulateError('Connection refused', 1)
      })

      const result = await service.testConnection('/project')

      expect(result.success).toBe(false)
      expect(result.error).toContain('Connection refused')
    })

    it('should validate Docker settings before testing', async () => {
      // Validation throws synchronously, so we use expect().rejects or try/catch
      await expect(
        service.testConnection('/project', {
          executionMode: 'docker-compose',
          composePath: '../../../etc/passwd'
        })
      ).rejects.toThrow('within project directory')
    })
  })
})
