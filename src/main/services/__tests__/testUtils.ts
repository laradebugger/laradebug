import { vi } from 'vitest'
import type { DockerSettings, Project, ExecutionResult } from '../../../shared/types'

/**
 * Create a mock project for testing
 */
export function createMockProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'test-project-id',
    name: 'Test Project',
    path: '/test/project/path',
    lastOpened: new Date().toISOString(),
    phpVersion: '8.2.0',
    laravelVersion: '10.0.0',
    ...overrides
  }
}

/**
 * Create mock Docker settings for testing
 */
export function createMockDockerSettings(overrides: Partial<DockerSettings> = {}): DockerSettings {
  return {
    executionMode: 'docker-compose',
    composePath: 'docker-compose.yml',
    composeService: 'app',
    workDir: '/var/www/html',
    phpPath: 'php',
    ...overrides
  }
}

/**
 * Create a mock execution result
 */
export function createMockExecutionResult(
  overrides: Partial<ExecutionResult> = {}
): ExecutionResult {
  return {
    status: 'ok',
    resultMode: 'all',
    blocks: [],
    exception: null,
    parseError: null,
    notices: [],
    sqlQueries: [],
    httpRequests: [],
    stderr: '',
    runId: 'run_test',
    source: { kind: 'user' },
    exitCode: 0,
    executionTime: 100,
    output: '',
    ...overrides
  }
}

/**
 * Create a mock Laravel .env file content
 */
export function createMockEnvFile(overrides: Record<string, string> = {}): string {
  const defaults: Record<string, string> = {
    APP_NAME: 'Laravel',
    APP_ENV: 'local',
    APP_KEY: 'base64:test-key',
    APP_DEBUG: 'true',
    APP_URL: 'http://localhost',
    DB_CONNECTION: 'mysql',
    DB_HOST: '127.0.0.1',
    DB_PORT: '3306',
    DB_DATABASE: 'laravel',
    DB_USERNAME: 'root',
    DB_PASSWORD: ''
  }

  const combined = { ...defaults, ...overrides }
  return Object.entries(combined)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')
}

/**
 * Create a mock composer.json content
 */
export function createMockComposerJson(overrides: Record<string, unknown> = {}): string {
  const defaults = {
    name: 'laravel/laravel',
    type: 'project',
    require: {
      php: '^8.1',
      'laravel/framework': '^10.0'
    },
    'require-dev': {
      'laravel/sail': '^1.18',
      'spatie/laravel-ray': '^1.0'
    },
    autoload: {
      'psr-4': {
        'App\\': 'app/',
        'Database\\Factories\\': 'database/factories/',
        'Database\\Seeders\\': 'database/seeders/'
      }
    }
  }

  return JSON.stringify({ ...defaults, ...overrides }, null, 2)
}

/**
 * Create a mock tinker output (PHP serialized format)
 */
export function createMockTinkerOutput(value: unknown): string {
  if (value === null) {
    return '= null'
  }
  if (typeof value === 'boolean') {
    return `= ${value}`
  }
  if (typeof value === 'number') {
    return `= ${value}`
  }
  if (typeof value === 'string') {
    return `= "${value}"`
  }
  if (Array.isArray(value)) {
    return `= ${JSON.stringify(value)}`
  }
  if (typeof value === 'object') {
    return `= ${JSON.stringify(value)}`
  }
  return `= ${String(value)}`
}

/**
 * Create SQL query output from tinker
 */
export function createMockSqlQueryOutput(queries: string[]): string {
  const lines = queries.map((q) => `[SQL] ${q}`)
  return lines.join('\n')
}

/**
 * Wait for a specified number of milliseconds
 */
export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Wait for an event to be emitted on an EventEmitter
 */
export function waitForEvent<T>(
  emitter: { once: (event: string, cb: (arg: T) => void) => void },
  event: string,
  timeout = 5000
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for event: ${event}`))
    }, timeout)

    emitter.once(event, (arg: T) => {
      clearTimeout(timer)
      resolve(arg)
    })
  })
}

/**
 * Mock file system for testing
 */
export function createMockFileSystem(): {
  fs: typeof import('fs/promises')
  setFile: (path: string, content: string) => void
  setDirectory: (path: string, files: string[]) => void
  clear: () => void
} {
  const files = new Map<string, string>()
  const directories = new Map<string, string[]>()

  const mockFs = {
    readFile: vi.fn(async (path: string) => {
      const content = files.get(path)
      if (content === undefined) {
        const error = new Error(
          `ENOENT: no such file or directory, open '${path}'`
        ) as NodeJS.ErrnoException
        error.code = 'ENOENT'
        throw error
      }
      return content
    }),

    writeFile: vi.fn(async (path: string, content: string) => {
      files.set(path, content)
    }),

    readdir: vi.fn(async (path: string) => {
      const dirFiles = directories.get(path)
      if (!dirFiles) {
        const error = new Error(
          `ENOENT: no such file or directory, scandir '${path}'`
        ) as NodeJS.ErrnoException
        error.code = 'ENOENT'
        throw error
      }
      return dirFiles
    }),

    stat: vi.fn(async (path: string) => {
      const isFile = files.has(path)
      const isDir = directories.has(path)

      if (!isFile && !isDir) {
        const error = new Error(
          `ENOENT: no such file or directory, stat '${path}'`
        ) as NodeJS.ErrnoException
        error.code = 'ENOENT'
        throw error
      }

      return {
        isFile: () => isFile,
        isDirectory: () => isDir,
        size: isFile ? files.get(path)!.length : 0,
        mtime: new Date(),
        birthtime: new Date()
      }
    }),

    access: vi.fn(async (path: string) => {
      if (!files.has(path) && !directories.has(path)) {
        const error = new Error(
          `ENOENT: no such file or directory, access '${path}'`
        ) as NodeJS.ErrnoException
        error.code = 'ENOENT'
        throw error
      }
    }),

    mkdir: vi.fn(async (path: string) => {
      directories.set(path, [])
    }),

    unlink: vi.fn(async (path: string) => {
      files.delete(path)
    }),

    rmdir: vi.fn(async (path: string) => {
      directories.delete(path)
    })
  }

  return {
    fs: mockFs as unknown as typeof import('fs/promises'),
    setFile: (path: string, content: string) => files.set(path, content),
    setDirectory: (path: string, fileList: string[]) => directories.set(path, fileList),
    clear: () => {
      files.clear()
      directories.clear()
    }
  }
}

/**
 * Capture console output during a test
 */
export function captureConsole(): {
  logs: string[]
  errors: string[]
  warns: string[]
  restore: () => void
} {
  const logs: string[] = []
  const errors: string[] = []
  const warns: string[] = []

  const originalLog = console.log
  const originalError = console.error
  const originalWarn = console.warn

  console.log = (...args: unknown[]) => {
    logs.push(args.map(String).join(' '))
  }
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(' '))
  }
  console.warn = (...args: unknown[]) => {
    warns.push(args.map(String).join(' '))
  }

  return {
    logs,
    errors,
    warns,
    restore: () => {
      console.log = originalLog
      console.error = originalError
      console.warn = originalWarn
    }
  }
}

/**
 * Mock for process.env that can be reset
 */
export function createMockEnv(initial: Record<string, string> = {}): {
  env: NodeJS.ProcessEnv
  set: (key: string, value: string) => void
  unset: (key: string) => void
  reset: () => void
} {
  const originalEnv = { ...process.env }
  const mockEnv = { ...process.env, ...initial }

  return {
    env: mockEnv,
    set: (key: string, value: string) => {
      mockEnv[key] = value
    },
    unset: (key: string) => {
      delete mockEnv[key]
    },
    reset: () => {
      Object.keys(mockEnv).forEach((key) => delete mockEnv[key])
      Object.assign(mockEnv, originalEnv)
    }
  }
}
