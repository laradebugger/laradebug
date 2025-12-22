import * as fs from 'fs/promises'
import * as path from 'path'
import { spawn } from 'child_process'
import { parse as parseYaml } from 'yaml'
import { DockerDetectionResult } from '../../shared/types'

/**
 * Service for detecting Docker/Sail configurations in Laravel projects
 */
export class DockerDetectionService {
  private readonly composeFileNames = [
    'docker-compose.yml',
    'docker-compose.yaml',
    'compose.yml',
    'compose.yaml'
  ]

  /**
   * Detect Docker/Sail configuration in a project
   */
  async detectProjectType(projectPath: string): Promise<DockerDetectionResult> {
    // Check if Docker is installed on the system first
    const dockerInstalled = await this.isDockerInstalled()

    // Check for sail binary and docker-compose files
    const hasSailBinary = await this.hasSailBinary(projectPath)
    const dockerComposeFiles = await this.findDockerComposeFiles(projectPath)
    const hasDockerCompose = dockerComposeFiles.length > 0

    // Sail requires both the sail binary AND a docker-compose.yml AND Docker installed
    const hasSail = dockerInstalled && hasSailBinary && hasDockerCompose

    let services: string[] = []
    let sailServiceName: string | null = null
    let defaultService: string | null = null

    // Parse the first compose file found to get services
    if (dockerComposeFiles.length > 0) {
      const primaryCompose = dockerComposeFiles[0]
      const allServices = await this.parseComposeServices(primaryCompose)

      // Filter to only show PHP-capable services (exclude mysql, redis, etc.)
      services = this.filterPhpCapableServices(allServices)

      // Check for Sail's default service name
      if (hasSail) {
        sailServiceName = this.detectSailService(allServices)
      }

      // Set default service
      if (sailServiceName) {
        defaultService = sailServiceName
      } else if (services.includes('app')) {
        defaultService = 'app'
      } else if (services.length > 0) {
        defaultService = services[0]
      }
    }

    return {
      hasSail,
      hasDockerCompose: dockerInstalled && hasDockerCompose,
      dockerComposeFiles,
      sailServiceName,
      defaultService,
      services
    }
  }

  /**
   * Check if Docker is installed on the system
   */
  private async isDockerInstalled(): Promise<boolean> {
    return new Promise((resolve) => {
      const proc = spawn('docker', ['--version'], {
        stdio: ['ignore', 'pipe', 'pipe']
      })

      proc.on('close', (code) => {
        resolve(code === 0)
      })

      proc.on('error', () => {
        resolve(false)
      })

      // Timeout after 2 seconds
      setTimeout(() => {
        proc.kill()
        resolve(false)
      }, 2000)
    })
  }

  /**
   * Check if Laravel Sail binary exists in vendor/bin
   */
  private async hasSailBinary(projectPath: string): Promise<boolean> {
    const sailPath = path.join(projectPath, 'vendor', 'bin', 'sail')
    try {
      await fs.access(sailPath)
      return true
    } catch {
      return false
    }
  }

  /**
   * Find all docker-compose files in the project
   */
  private async findDockerComposeFiles(projectPath: string): Promise<string[]> {
    const found: string[] = []

    for (const fileName of this.composeFileNames) {
      const filePath = path.join(projectPath, fileName)
      try {
        await fs.access(filePath)
        found.push(filePath)
      } catch {
        // File doesn't exist
      }
    }

    return found
  }

  /**
   * Parse a docker-compose file and extract service names
   */
  private async parseComposeServices(composePath: string): Promise<string[]> {
    try {
      const content = await fs.readFile(composePath, 'utf-8')
      const parsed = parseYaml(content)

      if (parsed && typeof parsed === 'object' && 'services' in parsed) {
        const services = parsed.services
        if (services && typeof services === 'object') {
          return Object.keys(services)
        }
      }

      return []
    } catch (error) {
      console.error(`Failed to parse compose file ${composePath}:`, error)
      return []
    }
  }

  /**
   * Filter out services that cannot run PHP/Tinker commands
   * These are typically database, cache, mail, and other infrastructure services
   */
  private filterPhpCapableServices(services: string[]): string[] {
    const nonPhpPatterns = [
      'mysql',
      'mariadb',
      'postgres',
      'pgsql',
      'mongo',
      'redis',
      'memcached',
      'mailpit',
      'mailhog',
      'minio',
      'meilisearch',
      'typesense',
      'soketi',
      'selenium',
      'database',
      'db',
      'cache',
      'queue',
      'scheduler'
    ]

    return services.filter((service) => {
      const lower = service.toLowerCase()
      return !nonPhpPatterns.some((pattern) => lower.includes(pattern))
    })
  }

  /**
   * Detect Sail service name from services list
   * Sail typically uses 'laravel.test' as the main service
   */
  private detectSailService(services: string[]): string | null {
    // Sail's default service name
    if (services.includes('laravel.test')) {
      return 'laravel.test'
    }

    // Some users might rename it but keep a similar pattern
    const sailPatterns = ['laravel', 'app', 'web', 'php']
    for (const pattern of sailPatterns) {
      const match = services.find(
        (s) => s.toLowerCase().includes(pattern) && !s.includes('mysql') && !s.includes('redis')
      )
      if (match) {
        return match
      }
    }

    return null
  }

  /**
   * Suggest Docker settings based on detection
   */
  suggestSettings(detection: DockerDetectionResult): {
    executionMode: 'local' | 'sail' | 'docker-compose' | 'docker'
    composeService?: string
    composePath?: string
  } | null {
    if (detection.hasSail && detection.sailServiceName) {
      return {
        executionMode: 'sail',
        composeService: detection.sailServiceName
      }
    }

    if (detection.hasDockerCompose && detection.defaultService) {
      return {
        executionMode: 'docker-compose',
        composeService: detection.defaultService,
        composePath: detection.dockerComposeFiles[0]
      }
    }

    return null
  }
}

export const dockerDetectionService = new DockerDetectionService()
