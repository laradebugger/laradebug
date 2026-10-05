import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createMockSpawn, MockChildProcess } from './mocks/mockChildProcess'
import { validateDockerSettings } from '../../utils/validateDockerSettings'
import { buildTinkerCommand } from '../../utils/tinkerCommand'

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
    it('should skip validation for local execution mode', () => {
      expect(() => validateDockerSettings('/project', { executionMode: 'local' })).not.toThrow()
      expect(() => validateDockerSettings('/project', undefined)).not.toThrow()
    })

    it('should reject compose path outside project directory', () => {
      expect(() =>
        validateDockerSettings('/project', {
          executionMode: 'docker-compose',
          composePath: '../outside/docker-compose.yml'
        })
      ).toThrow('Compose file path must be within project directory')
    })

    it('should reject absolute compose path', () => {
      expect(() =>
        validateDockerSettings('/project', {
          executionMode: 'docker-compose',
          composePath: '/etc/docker-compose.yml'
        })
      ).toThrow('Compose file path must be within project directory')
    })

    it('should accept valid compose path within project', () => {
      expect(() =>
        validateDockerSettings('/project', {
          executionMode: 'docker-compose',
          composePath: 'docker/docker-compose.yml'
        })
      ).not.toThrow()
    })

    it('should reject invalid container names', () => {
      const invalidNames = ['-invalid', 'in valid', 'in;ject', 'container`name', 'con$tainer']

      for (const name of invalidNames) {
        expect(() =>
          validateDockerSettings('/project', {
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
          validateDockerSettings('/project', {
            executionMode: 'docker',
            containerName: name
          })
        ).not.toThrow()
      }
    })

    it('should reject invalid service names', () => {
      expect(() =>
        validateDockerSettings('/project', {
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
          validateDockerSettings('/project', {
            executionMode: 'docker',
            containerName: 'app',
            phpPath
          })
        ).toThrow('Invalid PHP path')
      }
    })

    it('should reject relative work directory', () => {
      expect(() =>
        validateDockerSettings('/project', {
          executionMode: 'docker',
          containerName: 'app',
          workDir: 'relative/path'
        })
      ).toThrow('Invalid work directory: must be an absolute path')
    })

    it('should accept valid work directory', () => {
      expect(() =>
        validateDockerSettings('/project', {
          executionMode: 'docker',
          containerName: 'app',
          workDir: '/var/www/html'
        })
      ).not.toThrow()
    })
  })

  describe('buildTinkerCommand', () => {
    it('should build local PHP command by default', () => {
      const result = buildTinkerCommand('/project', 'echo "test"')

      expect(result.command).toBe('php')
      expect(result.args).toEqual(['artisan', 'tinker', '--execute=echo "test"'])
      expect(result.options.cwd).toBe('/project')
    })

    it('should build Sail command', () => {
      const result = buildTinkerCommand('/project', 'echo "test"', {
        executionMode: 'sail'
      })

      expect(result.command).toBe('./vendor/bin/sail')
      expect(result.args).toEqual(['php', 'artisan', 'tinker', '--execute=echo "test"'])
      expect(result.options.cwd).toBe('/project')
    })

    it('should build docker-compose command', () => {
      const result = buildTinkerCommand('/project', 'echo "test"', {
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
      const result = buildTinkerCommand('/project', 'echo "test"', {
        executionMode: 'docker',
        containerName: 'my-container',
        phpPath: 'php8.2',
        workDir: '/app'
      })

      expect(result.command).toBe('docker')
      expect(result.args).toContain('exec')
      expect(result.args).not.toContain('-T') // docker exec does not accept it
      expect(result.args).toContain('-w')
      expect(result.args).toContain('/app')
      expect(result.args).toContain('my-container')
      expect(result.args).toContain('php8.2')
      expect(result.args).toContain('artisan')
    })

    it('should throw if docker mode without container name', () => {
      expect(() =>
        buildTinkerCommand('/project', 'echo "test"', {
          executionMode: 'docker'
        })
      ).toThrow('Container name is required')
    })

    it('should use default values for docker-compose', () => {
      const result = buildTinkerCommand('/project', 'echo "test"', {
        executionMode: 'docker-compose'
      })

      expect(result.args).toContain('docker-compose.yml')
      expect(result.args).toContain('app')
      expect(result.args).toContain('/var/www/html')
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
    const RS = '\x1E'
    const record = (data: object): string => `\n${RS}LD ${JSON.stringify(data)}\n`

    beforeEach(() => {
      service = new TinkerService()
    })

    async function run(stdout: string, exitCode = 0, code = '$x = 1;') {
      const sessionId = await service.startSession('/project')
      const childProcess = await import('child_process')
      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput(stdout, exitCode))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })
      return service.execute(sessionId, code)
    }

    it('returns an error result for an unknown session', async () => {
      const result = await service.execute('nope', '1;')

      expect(result.status).toBe('error')
      expect(result.stderr).toBe('Session not found')
    })

    it('sends the runner, not the raw code, to php', async () => {
      const sessionId = await service.startSession('/project')
      const childProcess = await import('child_process')
      let args: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_c, a) => {
        args = a as string[]
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput(record({ type: 'end', reason: 'ok' }), 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      await service.execute(sessionId, '$x = 1;')

      const execute = args.find((a) => a.startsWith('--execute='))!
      expect(execute).toContain('LaradebugRunner::main(')
      expect(execute).toContain(Buffer.from('$x = 1;').toString('base64'))
      expect(execute).not.toContain('$x = 1;')
    })

    it('maps blocks, queries and printed text in order', async () => {
      const result = await run(
        record({ type: 'start', parser: 'nikic/php-parser@5' }) +
          record({ type: 'block', index: 1, label: '$x = 1', line: 1, dump: '1' }) +
          'printed\n' +
          record({
            type: 'query',
            query: 'select 1',
            bindings: [],
            time: 0.4,
            connection: 'sqlite'
          }) +
          record({
            type: 'block',
            index: 2,
            label: 'DB::select("select 1")',
            line: 2,
            dump: 'array:1 []'
          }) +
          record({ type: 'end', reason: 'ok' })
      )

      expect(result.status).toBe('ok')
      expect(result.blocks).toEqual([
        { kind: 'expression', index: 1, label: '$x = 1', line: 1, text: '1' },
        { kind: 'output', text: 'printed' },
        {
          kind: 'expression',
          index: 2,
          label: 'DB::select("select 1")',
          line: 2,
          text: 'array:1 []'
        }
      ])
      expect(result.sqlQueries).toEqual([
        { query: 'select 1', bindings: [], time: 0.4, connection: 'sqlite' }
      ])
      expect(result.output).toContain('#1 $x = 1\n1')
      expect(result.output).toContain('printed')
    })

    it('treats dd() as a normal run that kept its queries', async () => {
      const result = await run(
        record({ type: 'start', parser: 'nikic/php-parser@5' }) +
          record({
            type: 'query',
            query: 'select 1',
            bindings: [],
            time: 0.2,
            connection: 'sqlite'
          }) +
          '"stop"\n' +
          record({ type: 'end', reason: 'exit' }),
        1
      )

      expect(result.status).toBe('ok')
      expect(result.sqlQueries).toHaveLength(1)
      expect(result.blocks).toEqual([{ kind: 'output', text: '"stop"' }])
    })

    it('reports an exception with the user line and keeps earlier blocks', async () => {
      const result = await run(
        record({ type: 'start', parser: 'nikic/php-parser@5' }) +
          record({ type: 'block', index: 1, label: '$x = 1', line: 1, dump: '1' }) +
          record({
            type: 'exception',
            class: 'RuntimeException',
            message: 'boom',
            line: 2,
            frames: [{ file: 'your code', line: 2, call: null, isVendor: false, isUser: true }],
            previous: null
          }) +
          record({ type: 'end', reason: 'exception' })
      )

      expect(result.status).toBe('error')
      expect(result.exception?.class).toBe('RuntimeException')
      expect(result.exception?.line).toBe(2)
      expect(result.blocks).toHaveLength(1)
      expect(result.output).toContain('RuntimeException: boom')
    })

    it('reports a parse error without running anything', async () => {
      const result = await run(
        record({ type: 'start', parser: 'nikic/php-parser@5' }) +
          record({ type: 'parseError', message: "Syntax error, unexpected ')'", line: 3 }) +
          record({ type: 'end', reason: 'parseError' })
      )

      expect(result.status).toBe('error')
      expect(result.parseError).toEqual({ message: "Syntax error, unexpected ')'", line: 3 })
      expect(result.blocks).toEqual([])
    })

    it('is an error when the process fails before the runner started', async () => {
      const sessionId = await service.startSession('/project')
      const childProcess = await import('child_process')
      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateError('Could not open input file: artisan', 1))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const result = await service.execute(sessionId, '1;')

      expect(result.status).toBe('error')
      expect(result.stderr).toContain('Could not open input file')
      expect(result.blocks).toEqual([])
    })

    it('keeps plain output as ok when the runner never reported but php exited 0', async () => {
      const result = await run('just text\n', 0)

      expect(result.status).toBe('ok')
      expect(result.blocks).toEqual([{ kind: 'output', text: 'just text' }])
    })

    it('carries a notice from the runner', async () => {
      const result = await run(
        record({ type: 'start', parser: null }) +
          record({ type: 'notice', message: 'nikic/php-parser was not found' }) +
          record({ type: 'end', reason: 'ok' })
      )

      expect(result.notices).toEqual(['nikic/php-parser was not found'])
    })

    it('refuses code over 100 KB without spawning', async () => {
      const sessionId = await service.startSession('/project')
      const childProcess = await import('child_process')

      const result = await service.execute(sessionId, 'x'.repeat(100 * 1024 + 1))

      expect(result.status).toBe('error')
      expect(result.stderr).toMatch(/100 KB/)
      expect(childProcess.spawn).not.toHaveBeenCalled()
    })

    it('maps a warning record to a warning block and the plain text', async () => {
      const result = await run(
        record({ type: 'start', parser: 'nikic/php-parser@5', mode: 'all' }) +
          record({
            type: 'warning',
            level: 'Warning',
            message: 'Undefined array key "x"',
            line: 2,
            file: 'your code',
            isUser: true
          }) +
          record({ type: 'end', reason: 'ok' })
      )

      expect(result.status).toBe('ok')
      expect(result.resultMode).toBe('all')
      expect(result.blocks).toEqual([
        {
          kind: 'warning',
          level: 'Warning',
          message: 'Undefined array key "x"',
          line: 2,
          file: 'your code'
        }
      ])
      expect(result.output).toContain('Warning: Undefined array key "x" (line 2)')
    })

    it('passes the result mode to the runner', async () => {
      const sessionId = await service.startSession('/project')
      const childProcess = await import('child_process')
      let args: string[] = []
      vi.mocked(childProcess.spawn).mockImplementationOnce((_c, a) => {
        args = a as string[]
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput(record({ type: 'end', reason: 'ok' }), 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      await service.execute(sessionId, '1;', { resultMode: 'explicit' })

      const execute = args.find((a) => a.startsWith('--execute='))!
      const options = JSON.stringify({
        mode: 'tinker',
        captureSql: true,
        valueLimits: { maxItems: 200, maxString: 10000, maxDepth: 8 },
        captureHttp: false,
        resultMode: 'explicit'
      })
      expect(execute).toContain(Buffer.from(options).toString('base64'))
    })

    it('cleans Tinker noise out of printed text', async () => {
      const result = await run(
        record({ type: 'start', parser: 'nikic/php-parser@5' }) +
          "[!] Aliasing 'User' to 'App\\Models\\User' for this Tinker session.\n" +
          '"once" // vendor/psy/psysh/src/ExecutionClosure.php(41) : eval()\'d code(66) : eval()\'d code:1\n' +
          '<warning> WARNING </warning> Undefined array key "missing"\n' +
          record({ type: 'end', reason: 'ok' })
      )

      expect(result.blocks).toEqual([
        { kind: 'output', text: '"once"\n WARNING  Undefined array key "missing"' }
      ])
    })

    it('rejects a run id that is not a plain token', async () => {
      const sessionId = await service.startSession('/project')
      const childProcess = await import('child_process')

      const result = await service.execute(sessionId, '1;', { executionId: 'x"; rm -rf /' })

      expect(result.status).toBe('error')
      expect(result.stderr).toMatch(/run id/i)
      expect(childProcess.spawn).not.toHaveBeenCalled()
    })

    it('cancels through the run id', async () => {
      const sessionId = await service.startSession('/project')
      const childProcess = await import('child_process')
      let proc: MockChildProcess | null = null
      vi.mocked(childProcess.spawn).mockImplementationOnce(() => {
        proc = new MockChildProcess()
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      const pending = service.execute(sessionId, 'sleep(10);')
      await new Promise((r) => setImmediate(r))
      expect(service.cancelExecution(sessionId)).toBe(true)
      const result = await pending

      expect(result.status).toBe('cancelled')
      expect(proc!.kill).toHaveBeenCalled()
    })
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

describe('outcomeToResult', () => {
  it('copies the value tree from a block record into the result', async () => {
    const { outcomeToResult } = await import('../TinkerService')
    const result = outcomeToResult({
      end: 'exited',
      exitCode: 0,
      stderr: '',
      executionTime: 5,
      items: [
        { kind: 'record', record: { type: 'start', parser: 'v5', mode: 'all' } },
        {
          kind: 'record',
          record: {
            type: 'block',
            index: 1,
            label: '1 + 1',
            line: 1,
            dump: '2',
            value: { t: 'int', v: 2 }
          }
        },
        { kind: 'record', record: { type: 'end', reason: 'ok' } }
      ]
    })
    expect(result.blocks[0]).toMatchObject({
      kind: 'expression',
      text: '2',
      value: { t: 'int', v: 2 }
    })
  })

  it('gives every result a run id and the user as its source', async () => {
    const { outcomeToResult, emptyResult } = await import('../TinkerService')
    const ok = outcomeToResult({
      end: 'exited',
      exitCode: 0,
      stderr: '',
      executionTime: 1,
      items: [{ kind: 'record', record: { type: 'end', reason: 'ok' } }]
    })
    expect(ok.runId).toMatch(/^run_[0-9a-f-]{36}$/)
    expect(ok.source).toEqual({ kind: 'user' })
    const failed = emptyResult('error', 'boom')
    expect(failed.runId).toMatch(/^run_/)
    expect(failed.runId).not.toBe(ok.runId)
  })

  it('copies origin onto queries, requests and warnings and tolerates its absence', async () => {
    const { outcomeToResult } = await import('../TinkerService')
    const request = {
      id: 'http_1',
      timestamp: 't',
      method: 'GET' as const,
      url: 'http://x',
      requestHeaders: {},
      requestBody: null,
      statusCode: 200,
      responseHeaders: {},
      responseBody: null,
      duration: 1,
      error: null
    }
    const result = outcomeToResult({
      end: 'exited',
      exitCode: 0,
      stderr: '',
      executionTime: 5,
      items: [
        {
          kind: 'record',
          record: {
            type: 'query',
            query: 'select 1',
            bindings: [],
            time: 1,
            connection: 'sqlite',
            origin: { line: 3, block: 2 }
          }
        },
        {
          kind: 'record',
          record: {
            type: 'query',
            query: 'select 2',
            bindings: [],
            time: 1,
            connection: 'sqlite',
            origin: null
          }
        },
        {
          kind: 'record',
          record: { type: 'request', request: { ...request, origin: { line: 4, block: null } } }
        },
        {
          kind: 'record',
          record: {
            type: 'warning',
            level: 'Warning',
            message: 'm',
            line: 3,
            file: 'f',
            isUser: true,
            origin: { line: 3, block: 2 }
          }
        },
        { kind: 'record', record: { type: 'end', reason: 'ok' } }
      ]
    })
    expect(result.sqlQueries[0].origin).toEqual({ line: 3, block: 2 })
    expect(result.sqlQueries[1]).not.toHaveProperty('origin')
    expect(result.httpRequests[0].origin).toEqual({ line: 4, block: null })
    expect(result.blocks[0]).toMatchObject({ kind: 'warning', origin: { line: 3, block: 2 } })
  })
})

describe('TinkerService.loadRelation', () => {
  it('refuses a class or relation name that is not an identifier', async () => {
    const { TinkerService } = await import('../TinkerService')
    const service = new TinkerService()
    await expect(
      service.loadRelation('/p', { class: 'App\\Models\\User; drop', key: 1, relation: 'posts' })
    ).rejects.toThrow(/class/)
    await expect(
      service.loadRelation('/p', { class: 'App\\Models\\User', key: 1, relation: 'posts()' })
    ).rejects.toThrow(/relation/)
  })

  it('passes the input as base64 JSON and returns the result record', async () => {
    const { TinkerService } = await import('../TinkerService')
    const { phpRunner } = await import('../PhpRunner')
    const run = vi.spyOn(phpRunner, 'run').mockResolvedValue({
      end: 'exited',
      exitCode: 0,
      stderr: '',
      executionTime: 1,
      items: [
        {
          kind: 'record',
          record: {
            type: 'result',
            data: { t: 'collection', items: [], count: 0, class: 'C', id: 1, model: null }
          }
        }
      ]
    })
    const service = new TinkerService()
    const node = await service.loadRelation('/p', {
      class: 'App\\Models\\User',
      key: 1,
      relation: 'posts'
    })
    expect(node).toMatchObject({ t: 'collection' })
    // the user-code slot holds our script as base64; the script holds the payload as base64
    const source = run.mock.calls[0][0].source
    const codeB64 = source
      .trim()
      .split('\n')
      .pop()!
      .match(/main\('([^']*)'/)![1]
    const code = Buffer.from(codeB64, 'base64').toString('utf8')
    expect(code).not.toContain('App\\Models')
    const payload = Buffer.from(
      JSON.stringify({ class: 'App\\Models\\User', key: 1, relation: 'posts' })
    ).toString('base64')
    expect(code).toContain(`base64_decode('${payload}')`)
    expect(code).toContain('getRelationValue')
    run.mockRestore()
  })
})

describe('TinkerService.projectInfo', () => {
  it('runs a result-mode script and returns the record', async () => {
    const { TinkerService } = await import('../TinkerService')
    const { phpRunner } = await import('../PhpRunner')
    const run = vi.spyOn(phpRunner, 'run').mockResolvedValue({
      end: 'exited',
      exitCode: 0,
      stderr: '',
      executionTime: 1,
      items: [
        {
          kind: 'record',
          record: {
            type: 'result',
            data: {
              php: '8.3.12',
              laravel: '11.9.0',
              connection: 'sqlite',
              database: '/p/database/database.sqlite'
            }
          }
        }
      ]
    })
    const info = await new TinkerService().projectInfo('/p')
    expect(info).toEqual({
      php: '8.3.12',
      laravel: '11.9.0',
      connection: 'sqlite',
      database: '/p/database/database.sqlite'
    })
    // The options ride along as base64 JSON inside the runner source
    const source = String(run.mock.calls[0][0].source)
    const options = [...source.matchAll(/'([A-Za-z0-9+/=]{20,})'/g)]
      .map((m) => Buffer.from(m[1], 'base64').toString('utf8'))
      .find((t) => t.startsWith('{'))
    expect(options).toContain('"mode":"result"')
    // APP_ENV and the database host, for the production badge
    const php = [...source.matchAll(/'([A-Za-z0-9+/=]{20,})'/g)]
      .map((m) => Buffer.from(m[1], 'base64').toString('utf8'))
      .join('\n')
    expect(php).toContain("'environment' => (string) app()->environment()")
    expect(php).toContain("'host' =>")
  })

  it('rejects when the project throws', async () => {
    const { TinkerService } = await import('../TinkerService')
    const { phpRunner } = await import('../PhpRunner')
    vi.spyOn(phpRunner, 'run').mockResolvedValue({
      end: 'exited',
      exitCode: 0,
      stderr: '',
      executionTime: 1,
      items: [
        {
          kind: 'record',
          record: {
            type: 'exception',
            class: 'RuntimeException',
            message: 'no db',
            file: 'f',
            line: 1,
            trace: []
          } as never
        }
      ]
    })
    await expect(new TinkerService().projectInfo('/p')).rejects.toThrow(/no db/)
  })
})
