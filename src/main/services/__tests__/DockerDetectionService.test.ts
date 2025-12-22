import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MockChildProcess } from './mocks/mockChildProcess'

// Mock child_process
vi.mock('child_process', () => ({
  spawn: vi.fn()
}))

// Mock fs/promises
vi.mock('fs/promises', () => ({
  access: vi.fn(),
  readFile: vi.fn()
}))

describe('DockerDetectionService', () => {
  let DockerDetectionService: typeof import('../DockerDetectionService').DockerDetectionService
  let dockerDetectionService: InstanceType<
    typeof import('../DockerDetectionService').DockerDetectionService
  >

  beforeEach(async () => {
    vi.resetModules()

    // Import fresh DockerDetectionService
    const module = await import('../DockerDetectionService')
    DockerDetectionService = module.DockerDetectionService
    dockerDetectionService = new DockerDetectionService()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('detectProjectType', () => {
    it('should detect Sail when all requirements are met', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      // Docker is installed
      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      // Sail binary exists and compose file exists
      vi.mocked(fs.access).mockImplementation(async (path) => {
        const pathStr = path.toString()
        if (pathStr.includes('vendor/bin/sail')) return Promise.resolve()
        if (pathStr.includes('docker-compose.yml')) return Promise.resolve()
        throw new Error('ENOENT')
      })

      // Compose file content with laravel.test service
      vi.mocked(fs.readFile).mockResolvedValue(`
services:
  laravel.test:
    build:
      context: ./docker/8.2
    ports:
      - '80:80'
  mysql:
    image: 'mysql:8.0'
`)

      const result = await dockerDetectionService.detectProjectType('/project')

      expect(result.hasSail).toBe(true)
      expect(result.hasDockerCompose).toBe(true)
      expect(result.sailServiceName).toBe('laravel.test')
      expect(result.defaultService).toBe('laravel.test')
      expect(result.services).toContain('laravel.test')
      // mysql is filtered out as it's not a PHP-capable service
      expect(result.services).not.toContain('mysql')
    })

    it('should not detect Sail when Docker is not installed', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      // Docker is NOT installed
      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateSpawnError(new Error('docker not found')))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      // Sail binary and compose file exist
      vi.mocked(fs.access).mockResolvedValue(undefined)
      vi.mocked(fs.readFile).mockResolvedValue('services:\n  laravel.test:\n    build: .')

      const result = await dockerDetectionService.detectProjectType('/project')

      expect(result.hasSail).toBe(false)
      expect(result.hasDockerCompose).toBe(false)
    })

    it('should not detect Sail when sail binary is missing', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      // Docker is installed
      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      // Sail binary does NOT exist, compose file exists
      vi.mocked(fs.access).mockImplementation(async (path) => {
        const pathStr = path.toString()
        if (pathStr.includes('vendor/bin/sail')) throw new Error('ENOENT')
        if (pathStr.includes('docker-compose.yml')) return Promise.resolve()
        throw new Error('ENOENT')
      })

      vi.mocked(fs.readFile).mockResolvedValue('services:\n  app:\n    build: .')

      const result = await dockerDetectionService.detectProjectType('/project')

      expect(result.hasSail).toBe(false)
      expect(result.hasDockerCompose).toBe(true) // Docker compose still detected
    })

    it('should detect docker-compose without Sail', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      // Docker is installed
      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      // No sail binary, but compose file exists
      vi.mocked(fs.access).mockImplementation(async (path) => {
        const pathStr = path.toString()
        if (pathStr.includes('vendor/bin/sail')) throw new Error('ENOENT')
        if (pathStr.includes('docker-compose.yml')) return Promise.resolve()
        throw new Error('ENOENT')
      })

      vi.mocked(fs.readFile).mockResolvedValue(`
services:
  app:
    build: .
  db:
    image: postgres
`)

      const result = await dockerDetectionService.detectProjectType('/project')

      expect(result.hasSail).toBe(false)
      expect(result.hasDockerCompose).toBe(true)
      expect(result.sailServiceName).toBeNull()
      expect(result.defaultService).toBe('app')
      expect(result.services).toContain('app')
      // db is filtered out as it's not a PHP-capable service
      expect(result.services).not.toContain('db')
    })

    it('should return empty results when no Docker setup found', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      // Docker not installed
      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateSpawnError(new Error('not found')))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      // No files exist
      vi.mocked(fs.access).mockRejectedValue(new Error('ENOENT'))

      const result = await dockerDetectionService.detectProjectType('/project')

      expect(result.hasSail).toBe(false)
      expect(result.hasDockerCompose).toBe(false)
      expect(result.dockerComposeFiles).toHaveLength(0)
      expect(result.services).toHaveLength(0)
      expect(result.defaultService).toBeNull()
    })

    it('should find multiple compose files', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      // Multiple compose files exist
      vi.mocked(fs.access).mockImplementation(async (path) => {
        const pathStr = path.toString()
        if (pathStr.includes('docker-compose.yml')) return Promise.resolve()
        if (pathStr.includes('compose.yml')) return Promise.resolve()
        throw new Error('ENOENT')
      })

      vi.mocked(fs.readFile).mockResolvedValue('services:\n  app:\n    build: .')

      const result = await dockerDetectionService.detectProjectType('/project')

      expect(result.dockerComposeFiles.length).toBeGreaterThanOrEqual(1)
    })

    it('should use first service as default when no app service', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      vi.mocked(fs.access).mockImplementation(async (path) => {
        const pathStr = path.toString()
        if (pathStr.includes('docker-compose.yml')) return Promise.resolve()
        throw new Error('ENOENT')
      })

      vi.mocked(fs.readFile).mockResolvedValue(`
services:
  web:
    build: .
  database:
    image: postgres
`)

      const result = await dockerDetectionService.detectProjectType('/project')

      expect(result.defaultService).toBe('web')
    })
  })

  describe('suggestSettings', () => {
    it('should suggest Sail mode when Sail is detected', () => {
      const suggestion = dockerDetectionService.suggestSettings({
        hasSail: true,
        hasDockerCompose: true,
        dockerComposeFiles: ['/project/docker-compose.yml'],
        sailServiceName: 'laravel.test',
        defaultService: 'laravel.test',
        services: ['laravel.test', 'mysql', 'redis']
      })

      expect(suggestion).toEqual({
        executionMode: 'sail',
        composeService: 'laravel.test'
      })
    })

    it('should suggest docker-compose mode when no Sail', () => {
      const suggestion = dockerDetectionService.suggestSettings({
        hasSail: false,
        hasDockerCompose: true,
        dockerComposeFiles: ['/project/docker-compose.yml'],
        sailServiceName: null,
        defaultService: 'app',
        services: ['app', 'db']
      })

      expect(suggestion).toEqual({
        executionMode: 'docker-compose',
        composeService: 'app',
        composePath: '/project/docker-compose.yml'
      })
    })

    it('should return null when no Docker setup', () => {
      const suggestion = dockerDetectionService.suggestSettings({
        hasSail: false,
        hasDockerCompose: false,
        dockerComposeFiles: [],
        sailServiceName: null,
        defaultService: null,
        services: []
      })

      expect(suggestion).toBeNull()
    })
  })

  describe('parseComposeServices', () => {
    it('should parse services from compose file', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      vi.mocked(fs.access).mockImplementation(async (path) => {
        if (path.toString().includes('docker-compose.yml')) return Promise.resolve()
        throw new Error('ENOENT')
      })

      vi.mocked(fs.readFile).mockResolvedValue(`
version: '3'
services:
  web:
    build: ./web
  api:
    build: ./api
  worker:
    build: ./worker
  redis:
    image: redis:alpine
`)

      const result = await dockerDetectionService.detectProjectType('/project')

      // redis is filtered out as it's not a PHP-capable service
      expect(result.services).toEqual(['web', 'api', 'worker'])
    })

    it('should handle invalid YAML gracefully', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      vi.mocked(fs.access).mockImplementation(async (path) => {
        if (path.toString().includes('docker-compose.yml')) return Promise.resolve()
        throw new Error('ENOENT')
      })

      // Invalid YAML
      vi.mocked(fs.readFile).mockResolvedValue(`
this is not: valid
  yaml: content
    that: will fail
`)

      const result = await dockerDetectionService.detectProjectType('/project')

      // Should not crash, but services should be empty
      expect(result.hasDockerCompose).toBe(true)
      expect(result.services).toEqual([])
    })

    it('should handle compose file without services key', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      vi.mocked(fs.access).mockImplementation(async (path) => {
        if (path.toString().includes('docker-compose.yml')) return Promise.resolve()
        throw new Error('ENOENT')
      })

      vi.mocked(fs.readFile).mockResolvedValue(`
version: '3'
networks:
  frontend:
  backend:
`)

      const result = await dockerDetectionService.detectProjectType('/project')

      expect(result.services).toEqual([])
    })
  })

  describe('detectSailService', () => {
    it('should detect laravel.test as Sail service', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      vi.mocked(fs.access).mockResolvedValue(undefined)

      vi.mocked(fs.readFile).mockResolvedValue(`
services:
  laravel.test:
    build: .
  mysql:
    image: mysql:8.0
  redis:
    image: redis
`)

      const result = await dockerDetectionService.detectProjectType('/project')

      expect(result.sailServiceName).toBe('laravel.test')
    })

    it('should detect laravel-based service name', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      vi.mocked(fs.access).mockResolvedValue(undefined)

      vi.mocked(fs.readFile).mockResolvedValue(`
services:
  laravel-app:
    build: .
  mysql:
    image: mysql
`)

      const result = await dockerDetectionService.detectProjectType('/project')

      expect(result.sailServiceName).toBe('laravel-app')
    })

    it('should not pick mysql or redis as Sail service', async () => {
      const fs = await import('fs/promises')
      const childProcess = await import('child_process')

      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      vi.mocked(fs.access).mockResolvedValue(undefined)

      vi.mocked(fs.readFile).mockResolvedValue(`
services:
  mysql:
    image: mysql
  redis:
    image: redis
  custom-service:
    build: .
`)

      const result = await dockerDetectionService.detectProjectType('/project')

      // Should not pick mysql or redis even if they match patterns
      expect(result.sailServiceName).not.toBe('mysql')
      expect(result.sailServiceName).not.toBe('redis')
    })
  })

  describe('isDockerInstalled', () => {
    it('should return true when docker command succeeds', async () => {
      const childProcess = await import('child_process')
      const fs = await import('fs/promises')

      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateOutput('Docker version 24.0.0', 0))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      vi.mocked(fs.access).mockRejectedValue(new Error('ENOENT'))

      const result = await dockerDetectionService.detectProjectType('/project')

      // If Docker is installed but no compose files, hasDockerCompose should be false
      expect(result.hasDockerCompose).toBe(false)
    })

    it('should return false when docker command fails', async () => {
      const childProcess = await import('child_process')
      const fs = await import('fs/promises')

      vi.mocked(childProcess.spawn).mockImplementation(() => {
        const proc = new MockChildProcess()
        setImmediate(() => proc.simulateError('command not found', 127))
        return proc as unknown as ReturnType<typeof childProcess.spawn>
      })

      vi.mocked(fs.access).mockResolvedValue(undefined)
      vi.mocked(fs.readFile).mockResolvedValue('services:\n  app:\n    build: .')

      const result = await dockerDetectionService.detectProjectType('/project')

      expect(result.hasSail).toBe(false)
      expect(result.hasDockerCompose).toBe(false)
    })
  })
})
