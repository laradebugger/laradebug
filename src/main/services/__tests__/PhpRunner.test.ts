import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MockChildProcess } from './mocks/mockChildProcess'
import { RECORD_SEPARATOR as RS } from '../../utils/runnerRecords'

vi.mock('child_process', () => ({ spawn: vi.fn() }))
vi.mock('../../utils/safeEnvironment', () => ({ getSafeEnvironment: () => ({ PATH: '/usr/bin' }) }))
vi.mock('../../utils/phpResolver', () => ({ resolvePhpPath: () => '/usr/bin/php' }))
vi.mock('../../utils/validateDockerSettings', () => ({
  validateDockerSettings: vi.fn(),
  validateSshSettings: vi.fn()
}))

const record = (data: object): string => `\n${RS}LD ${JSON.stringify(data)}\n`

describe('PhpRunner', () => {
  let PhpRunner: typeof import('../PhpRunner').PhpRunner
  let spawn: ReturnType<typeof vi.fn>
  const procs: MockChildProcess[] = []

  beforeEach(async () => {
    vi.resetModules()
    procs.length = 0
    const childProcess = await import('child_process')
    spawn = vi.mocked(childProcess.spawn) as unknown as ReturnType<typeof vi.fn>
    spawn.mockReset()
    spawn.mockImplementation(() => {
      const proc = new MockChildProcess()
      procs.push(proc)
      return proc as unknown as ReturnType<typeof childProcess.spawn>
    })
    PhpRunner = (await import('../PhpRunner')).PhpRunner
  })

  const request = (runId = 'run-1') => ({
    runId,
    projectPath: '/project',
    source: 'LaradebugRunner::main(...)',
    timeoutMs: 1000
  })

  it('spawns php with the run id and returns parsed items and the exit code', async () => {
    const runner = new PhpRunner()
    const promise = runner.run(request())
    await new Promise((r) => setImmediate(r))
    procs[0].simulateOutput(`hi${record({ type: 'end', reason: 'ok' })}`, 0)

    const outcome = await promise

    expect(spawn.mock.calls[0][1].slice(0, 2)).toEqual(['-d', 'laradebug.run=run-1'])
    expect(outcome.end).toBe('exited')
    expect(outcome.exitCode).toBe(0)
    expect(outcome.items[0]).toEqual({ kind: 'text', text: 'hi\n' })
    expect(outcome.items[1]).toEqual({ kind: 'record', record: { type: 'end', reason: 'ok' } })
  })

  it('reports stderr and a non-zero exit', async () => {
    const runner = new PhpRunner()
    const promise = runner.run(request())
    await new Promise((r) => setImmediate(r))
    procs[0].simulateError('PHP Fatal error: nope', 255)

    const outcome = await promise

    expect(outcome.end).toBe('exited')
    expect(outcome.exitCode).toBe(255)
    expect(outcome.stderr).toContain('nope')
    expect(outcome.items).toEqual([])
  })

  it('kills the process and reports a timeout', async () => {
    vi.useFakeTimers()
    const runner = new PhpRunner()
    const promise = runner.run({ ...request(), timeoutMs: 50 })
    await vi.advanceTimersByTimeAsync(60)

    const outcome = await promise

    expect(procs[0].kill).toHaveBeenCalled()
    expect(outcome.end).toBe('timeout')
    vi.useRealTimers()
  })

  it('cancels a running process', async () => {
    const runner = new PhpRunner()
    const promise = runner.run(request())
    await new Promise((r) => setImmediate(r))

    expect(runner.cancel('run-1')).toBe(true)
    const outcome = await promise

    expect(procs[0].kill).toHaveBeenCalledWith('SIGTERM')
    expect(outcome.end).toBe('cancelled')
    expect(runner.cancel('run-1')).toBe(false)
  })

  it('also runs the remote kill command for a docker run', async () => {
    const runner = new PhpRunner()
    const promise = runner.run({
      ...request(),
      dockerSettings: { executionMode: 'docker', containerName: 'app-1' }
    })
    await new Promise((r) => setImmediate(r))

    runner.cancel('run-1')
    await promise

    const killCall = spawn.mock.calls.find((call) => call[1].includes('pkill'))
    expect(killCall).toBeDefined()
    expect(killCall![1]).toEqual(['exec', 'app-1', 'pkill', '-f', 'laradebug.ru[n]=run-1'])
  })

  it('refuses a sixth concurrent run', async () => {
    const runner = new PhpRunner()
    const running = Array.from({ length: 5 }, (_, i) => runner.run(request(`run-${i}`)))
    await new Promise((r) => setImmediate(r))

    const sixth = await runner.run(request('run-6'))

    expect(sixth.end).toBe('refused')
    expect(sixth.error).toMatch(/concurrent/)
    procs.forEach((p) => p.simulateOutput('', 0))
    await Promise.all(running)
  })

  it('does not let database calls use up the budget for runs', async () => {
    const runner = new PhpRunner()
    const dbCalls = Array.from({ length: 5 }, (_, i) =>
      runner.run({ ...request(`db-${i}`), pool: 'database' })
    )
    await new Promise((r) => setImmediate(r))

    const tinkerRun = runner.run(request('run-1'))
    await new Promise((r) => setImmediate(r))

    expect(procs).toHaveLength(6)
    procs.forEach((p) => p.simulateOutput('', 0))
    expect((await tinkerRun).end).toBe('exited')
    await Promise.all(dbCalls)
  })

  it('reports a spawn failure', async () => {
    const runner = new PhpRunner()
    const promise = runner.run(request())
    await new Promise((r) => setImmediate(r))
    procs[0].emit('error', new Error('spawn php ENOENT'))

    const outcome = await promise

    expect(outcome.end).toBe('spawnError')
    expect(outcome.error).toBe('spawn php ENOENT')
  })
})
