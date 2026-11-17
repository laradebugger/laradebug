import * as fs from 'fs/promises'
import * as path from 'path'
import * as net from 'net'
import { exec, execFile } from 'child_process'
import { promisify } from 'util'
import type { EnvConfig, ServiceCheckResult, ServiceStatus, SshSettings } from '../../shared/types'
import { buildSshArgs } from '../utils/tinkerCommand'

const execAsync = promisify(exec)
const execFileAsync = promisify(execFile)

export class StatusCheckService {
  /**
   * Execute a command on a remote server via SSH.
   * Uses execFile to bypass the local shell — SSH receives the command as a single
   * argument and passes it to the remote shell for interpretation.
   */
  private async execRemote(
    command: string,
    ssh: SshSettings
  ): Promise<{ stdout: string; stderr: string }> {
    const args = buildSshArgs(ssh)
    args.push(command)
    return execFileAsync('ssh', args, { timeout: 15000 })
  }

  /**
   * Parse .env file and extract relevant configuration
   */
  async parseEnvFile(projectPath: string, ssh?: SshSettings): Promise<EnvConfig> {
    const defaultConfig: EnvConfig = {
      dbConnection: null,
      dbHost: null,
      dbPort: null,
      cacheDriver: null,
      redisHost: null,
      redisPort: null,
      queueConnection: null
    }

    try {
      let envContent: string
      if (ssh) {
        const { stdout } = await this.execRemote(`cat ${ssh.remotePath}/.env`, ssh)
        envContent = stdout
      } else {
        const envPath = path.join(projectPath, '.env')
        envContent = await fs.readFile(envPath, 'utf-8')
      }

      const getValue = (key: string): string | null => {
        const match = envContent.match(new RegExp(`^${key}=(.*)$`, 'm'))
        if (!match) return null
        // Remove quotes and trim
        return match[1].trim().replace(/^["']|["']$/g, '')
      }

      const dbPort = getValue('DB_PORT')
      const redisPort = getValue('REDIS_PORT')

      return {
        dbConnection: getValue('DB_CONNECTION'),
        dbHost: getValue('DB_HOST') || '127.0.0.1',
        dbPort: dbPort ? parseInt(dbPort, 10) : null,
        // Laravel 11+ uses CACHE_STORE, older versions use CACHE_DRIVER
        cacheDriver: getValue('CACHE_STORE') || getValue('CACHE_DRIVER') || 'file',
        redisHost: getValue('REDIS_HOST') || '127.0.0.1',
        redisPort: redisPort ? parseInt(redisPort, 10) : 6379,
        queueConnection: getValue('QUEUE_CONNECTION') || 'sync'
      }
    } catch {
      return defaultConfig
    }
  }

  /**
   * Check if Nginx process is running
   * Note: nginx process names include "nginx: master process" and "nginx: worker process"
   * so we use pgrep -f to match any process with "nginx" in the command
   */
  async checkNginx(ssh?: SshSettings): Promise<ServiceStatus> {
    try {
      // When running via SSH, pgrep can match the SSH session's own shell process
      // since its command line contains "nginx". The [n]ginx trick prevents this:
      // the regex [n]ginx matches "nginx" but not the literal "[n]ginx" in the shell's args.
      const cmd = ssh ? 'pgrep -f "[n]ginx"' : 'pgrep -f "nginx"'
      const { stdout } = ssh ? await this.execRemote(cmd, ssh) : await execAsync(cmd)
      return stdout.trim() ? 'running' : 'stopped'
    } catch {
      return 'stopped'
    }
  }

  /**
   * Check if a port is open using TCP socket
   */
  private checkPort(host: string, port: number, timeout = 2000): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = new net.Socket()

      socket.setTimeout(timeout)

      socket.on('connect', () => {
        socket.destroy()
        resolve(true)
      })

      socket.on('timeout', () => {
        socket.destroy()
        resolve(false)
      })

      socket.on('error', () => {
        socket.destroy()
        resolve(false)
      })

      socket.connect(port, host)
    })
  }

  /**
   * Check if a port is open on a remote server via SSH
   */
  private async checkRemotePort(
    host: string,
    port: number,
    ssh: SshSettings
  ): Promise<ServiceStatus> {
    try {
      // Use bash to check TCP connectivity on the remote server
      // bash -c with /dev/tcp is widely available on Linux servers
      const cmd = `bash -c 'echo > /dev/tcp/${host}/${port}' 2>/dev/null && echo open || echo closed`
      const { stdout } = await this.execRemote(cmd, ssh)
      return stdout.trim().includes('open') ? 'running' : 'stopped'
    } catch {
      return 'stopped'
    }
  }

  /**
   * Check database connectivity based on driver
   */
  async checkDatabase(config: EnvConfig, ssh?: SshSettings): Promise<ServiceStatus> {
    if (!config.dbConnection) return 'unknown'

    // SQLite is always "running" - it's file-based
    if (config.dbConnection === 'sqlite') {
      return 'running'
    }

    const portMap: Record<string, number> = {
      mysql: 3306,
      mariadb: 3306,
      pgsql: 5432,
      sqlsrv: 1433
    }

    const defaultPort = portMap[config.dbConnection] || 3306
    const port = config.dbPort || defaultPort
    const host = config.dbHost || '127.0.0.1'

    if (ssh) {
      return this.checkRemotePort(host, port, ssh)
    }

    const isOpen = await this.checkPort(host, port)
    return isOpen ? 'running' : 'stopped'
  }

  /**
   * Check queue worker status (Horizon or queue:work/listen)
   * Checks if Horizon is running for this project by examining the process's working directory,
   * or falls back to checking for any queue:work/listen processes
   */
  async checkQueueWorker(
    projectPath: string,
    config: EnvConfig,
    ssh?: SshSettings
  ): Promise<ServiceStatus> {
    try {
      // In-process drivers have no external worker — always available.
      // `sync` runs jobs inline; `null` discards them. Neither needs a daemon.
      const driver = config.queueConnection
      if (driver === 'sync' || driver === 'null') {
        return 'running'
      }

      if (ssh) {
        return this.checkRemoteQueueWorker(ssh)
      }

      // Check for Horizon processes and get their PIDs
      const { stdout: horizonPids } = await execAsync(
        `pgrep -f "artisan horizon$" 2>/dev/null || pgrep -f "artisan horizon " 2>/dev/null`
      ).catch(() => ({ stdout: '' }))

      if (horizonPids.trim()) {
        // Check if any Horizon process is running from the project directory
        const pids = horizonPids.trim().split('\n')
        for (const pid of pids) {
          if (!pid) continue
          // Get the working directory of the process using lsof
          const { stdout: cwdOutput } = await execAsync(
            `lsof -p ${pid} 2>/dev/null | grep cwd | awk '{print $NF}'`
          ).catch(() => ({ stdout: '' }))

          if (cwdOutput.trim() === projectPath) {
            return 'running'
          }
        }
      }

      // Fall back to queue:work or queue:listen
      const { stdout: queuePids } = await execAsync(
        `pgrep -f "artisan queue:(work|listen)" 2>/dev/null`
      ).catch(() => ({ stdout: '' }))

      if (queuePids.trim()) {
        const pids = queuePids.trim().split('\n')
        for (const pid of pids) {
          if (!pid) continue
          const { stdout: cwdOutput } = await execAsync(
            `lsof -p ${pid} 2>/dev/null | grep cwd | awk '{print $NF}'`
          ).catch(() => ({ stdout: '' }))

          if (cwdOutput.trim() === projectPath) {
            return 'running'
          }
        }
      }

      return 'stopped'
    } catch {
      return 'stopped'
    }
  }

  /**
   * Check queue worker on a remote server
   */
  private async checkRemoteQueueWorker(ssh: SshSettings): Promise<ServiceStatus> {
    try {
      // Use [c]haracter-class trick to prevent pgrep from matching the SSH session's
      // own shell process, whose command line contains these search strings.
      // [a]rtisan matches "artisan" but not the literal "[a]rtisan" in the shell args.
      const cmd = `pgrep -f "[a]rtisan horizon" >/dev/null 2>&1 || pgrep -f "[a]rtisan queue:work" >/dev/null 2>&1 || pgrep -f "[a]rtisan queue:listen" >/dev/null 2>&1 && echo found || echo none`
      const { stdout } = await this.execRemote(cmd, ssh)
      return stdout.trim().includes('found') ? 'running' : 'stopped'
    } catch {
      return 'stopped'
    }
  }

  /**
   * Check cache driver status
   */
  async checkCache(
    config: EnvConfig,
    projectPath: string,
    ssh?: SshSettings
  ): Promise<ServiceStatus> {
    if (!config.cacheDriver) return 'unknown'

    switch (config.cacheDriver) {
      case 'file':
        // File cache - check if cache directory exists
        try {
          if (ssh) {
            const cmd = `test -d ${ssh.remotePath}/storage/framework/cache && echo yes || echo no`
            const { stdout } = await this.execRemote(cmd, ssh)
            return stdout.trim() === 'yes' ? 'running' : 'stopped'
          }
          await fs.access(path.join(projectPath, 'storage/framework/cache'))
          return 'running'
        } catch {
          return 'stopped'
        }

      case 'array':
        // Array cache is always available (in-memory, no external dependency)
        return 'running'

      case 'redis': {
        const redisHost = config.redisHost || '127.0.0.1'
        const redisPort = config.redisPort || 6379
        if (ssh) {
          return this.checkRemotePort(redisHost, redisPort, ssh)
        }
        const isOpen = await this.checkPort(redisHost, redisPort)
        return isOpen ? 'running' : 'stopped'
      }

      case 'memcached': {
        if (ssh) {
          return this.checkRemotePort('127.0.0.1', 11211, ssh)
        }
        // Default memcached port is 11211
        const isMemcachedOpen = await this.checkPort('127.0.0.1', 11211)
        return isMemcachedOpen ? 'running' : 'stopped'
      }

      case 'database':
        // Database cache depends on database being available
        return await this.checkDatabase(config, ssh)

      case 'dynamodb':
        // DynamoDB is AWS managed - assume configured correctly
        return 'running'

      default:
        return 'unknown'
    }
  }

  /**
   * Run all status checks for a project
   */
  async checkAllStatuses(projectPath: string, ssh?: SshSettings): Promise<ServiceCheckResult> {
    const envConfig = await this.parseEnvFile(projectPath, ssh)

    // Run checks in parallel for better performance
    const [nginx, database, queue, cache] = await Promise.all([
      this.checkNginx(ssh),
      this.checkDatabase(envConfig, ssh),
      this.checkQueueWorker(projectPath, envConfig, ssh),
      this.checkCache(envConfig, projectPath, ssh)
    ])

    return {
      statuses: {
        nginx,
        database,
        queue,
        cache,
        lastChecked: new Date().toISOString()
      },
      envConfig
    }
  }
}
