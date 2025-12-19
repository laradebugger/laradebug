import { EventEmitter } from 'events'
import { vi } from 'vitest'
import type { ChildProcess, SpawnOptions, ExecException } from 'child_process'

/**
 * Mock readable stream for stdout/stderr
 */
export class MockReadableStream extends EventEmitter {
  readable = true

  emitData(data: string): void {
    this.emit('data', Buffer.from(data))
  }

  emitEnd(): void {
    this.emit('end')
  }
}

/**
 * Mock writable stream for stdin
 */
export class MockWritableStream extends EventEmitter {
  writable = true
  private chunks: string[] = []

  write = vi.fn((chunk: string | Buffer): boolean => {
    this.chunks.push(chunk.toString())
    return true
  })

  end = vi.fn((): void => {
    this.emit('finish')
  })

  getWrittenData(): string {
    return this.chunks.join('')
  }

  clear(): void {
    this.chunks = []
  }
}

/**
 * Mock ChildProcess for testing spawn-based services
 */
export class MockChildProcess extends EventEmitter {
  stdout = new MockReadableStream()
  stderr = new MockReadableStream()
  stdin = new MockWritableStream()
  killed = false
  exitCode: number | null = null
  pid = Math.floor(Math.random() * 10000) + 1000

  kill = vi.fn((signal?: NodeJS.Signals | number): boolean => {
    if (!this.killed) {
      this.killed = true
      this.emit('exit', signal === 'SIGTERM' ? 0 : 1, signal || 'SIGTERM')
      this.emit('close', signal === 'SIGTERM' ? 0 : 1, signal || 'SIGTERM')
    }
    return true
  })

  /**
   * Simulate successful output and exit
   */
  simulateOutput(stdout: string, exitCode = 0): void {
    this.stdout.emitData(stdout)
    this.exitCode = exitCode
    this.emit('exit', exitCode, null)
    this.emit('close', exitCode, null)
  }

  /**
   * Simulate error output and exit
   */
  simulateError(stderr: string, exitCode = 1): void {
    this.stderr.emitData(stderr)
    this.exitCode = exitCode
    this.emit('exit', exitCode, null)
    this.emit('close', exitCode, null)
  }

  /**
   * Simulate spawn error (process fails to start)
   */
  simulateSpawnError(error: Error): void {
    this.emit('error', error)
  }

  /**
   * Simulate a timeout scenario (process doesn't exit)
   */
  simulateHang(): void {
    // Just don't emit any events
  }
}

/**
 * Factory to create a mock spawn function
 */
export function createMockSpawn(): {
  spawn: typeof import('child_process').spawn
  processes: MockChildProcess[]
  getLastProcess: () => MockChildProcess | undefined
} {
  const processes: MockChildProcess[] = []

  const mockSpawn = vi.fn(
    (
      _command: string,
      _args?: readonly string[],
      _options?: SpawnOptions
    ): ChildProcess => {
      const proc = new MockChildProcess()
      processes.push(proc)
      return proc as unknown as ChildProcess
    }
  )

  return {
    spawn: mockSpawn as unknown as typeof import('child_process').spawn,
    processes,
    getLastProcess: () => processes[processes.length - 1]
  }
}

/**
 * Factory to create a mock exec function
 */
export function createMockExec(): {
  exec: typeof import('child_process').exec
  setNextResult: (stdout: string, stderr?: string, error?: ExecException | null) => void
} {
  let nextResult = { stdout: '', stderr: '', error: null as ExecException | null }

  const mockExec = vi.fn(
    (
      _command: string,
      callback?: (error: ExecException | null, stdout: string, stderr: string) => void
    ) => {
      const proc = new MockChildProcess()

      // Call callback asynchronously
      if (callback) {
        setImmediate(() => {
          callback(nextResult.error, nextResult.stdout, nextResult.stderr)
        })
      }

      return proc as unknown as ChildProcess
    }
  )

  return {
    exec: mockExec as unknown as typeof import('child_process').exec,
    setNextResult: (stdout: string, stderr = '', error: ExecException | null = null) => {
      nextResult = { stdout, stderr, error }
    }
  }
}

/**
 * Helper to create a spawn mock that returns specific output
 */
export function createSpawnWithOutput(stdout: string, exitCode = 0): {
  spawn: typeof import('child_process').spawn
  process: MockChildProcess
} {
  const process = new MockChildProcess()

  const mockSpawn = vi.fn((): ChildProcess => {
    // Emit output asynchronously
    setImmediate(() => {
      process.simulateOutput(stdout, exitCode)
    })
    return process as unknown as ChildProcess
  })

  return {
    spawn: mockSpawn as unknown as typeof import('child_process').spawn,
    process
  }
}

/**
 * Helper to create a spawn mock that returns an error
 */
export function createSpawnWithError(stderr: string, exitCode = 1): {
  spawn: typeof import('child_process').spawn
  process: MockChildProcess
} {
  const process = new MockChildProcess()

  const mockSpawn = vi.fn((): ChildProcess => {
    setImmediate(() => {
      process.simulateError(stderr, exitCode)
    })
    return process as unknown as ChildProcess
  })

  return {
    spawn: mockSpawn as unknown as typeof import('child_process').spawn,
    process
  }
}
