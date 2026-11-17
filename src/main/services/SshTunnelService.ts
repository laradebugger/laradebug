import { spawn, ChildProcess } from 'child_process'
import { buildSshArgs } from '../utils/tinkerCommand'
import { validateSshSettings } from '../utils/validateDockerSettings'
import { logger } from './LoggerService'
import type { SshSettings } from '../../shared/types'

export class SshTunnelService {
  private tunnels: Map<string, ChildProcess> = new Map()

  private tunnelKey(ssh: SshSettings): string {
    return `${ssh.user}@${ssh.host}:${ssh.port || 22}`
  }

  async openTunnel(
    ssh: SshSettings,
    ports: number[]
  ): Promise<{ success: boolean; error?: string }> {
    validateSshSettings(ssh)

    const key = this.tunnelKey(ssh)

    // Reuse existing tunnel
    if (this.tunnels.has(key)) {
      logger.debug(`[SshTunnelService] Tunnel already open for ${key}`)
      return { success: true }
    }

    const args = buildSshArgs(ssh)
    // Remove -T (no TTY) since -N already implies no shell
    const tIdx = args.indexOf('-T')
    if (tIdx !== -1) args.splice(tIdx, 1)

    // Add tunnel-specific flags
    args.unshift('-N', '-o', 'ExitOnForwardFailure=yes')

    // Add reverse port forwards
    for (const port of ports) {
      args.splice(args.indexOf('-N') + 1, 0, '-R', `${port}:127.0.0.1:${port}`)
    }

    logger.info(`[SshTunnelService] Opening tunnel to ${key} for ports ${ports.join(', ')}`)

    return new Promise((resolve) => {
      let settled = false
      let stderrBuf = ''

      const proc = spawn('ssh', args, {
        stdio: ['ignore', 'ignore', 'pipe']
      })

      proc.stderr?.on('data', (data: Buffer) => {
        const text = data.toString()
        stderrBuf += text

        // Filter SSH noise
        if (this.isSshNoise(text)) return

        logger.debug(`[SshTunnelService] stderr: ${text.trim()}`)
      })

      proc.on('error', (err) => {
        logger.error('[SshTunnelService] Process error:', err)
        this.tunnels.delete(key)
        if (!settled) {
          settled = true
          resolve({ success: false, error: `Failed to spawn ssh: ${err.message}` })
        }
      })

      proc.on('close', (code) => {
        logger.debug(`[SshTunnelService] Tunnel closed for ${key} with code ${code}`)
        this.tunnels.delete(key)
        if (!settled) {
          settled = true
          const errMsg = stderrBuf.trim() || `SSH tunnel exited with code ${code}`
          resolve({ success: false, error: errMsg })
        }
      })

      this.tunnels.set(key, proc)

      // If process is still alive after 3s and no fatal errors, consider ready
      setTimeout(() => {
        if (!settled) {
          settled = true
          if (this.tunnels.has(key)) {
            logger.info(`[SshTunnelService] Tunnel ready for ${key}`)
            resolve({ success: true })
          } else {
            resolve({
              success: false,
              error: stderrBuf.trim() || 'Tunnel process exited unexpectedly'
            })
          }
        }
      }, 3000)
    })
  }

  async closeTunnel(ssh: SshSettings): Promise<void> {
    const key = this.tunnelKey(ssh)
    const proc = this.tunnels.get(key)
    if (!proc) return

    logger.info(`[SshTunnelService] Closing tunnel for ${key}`)
    this.tunnels.delete(key)

    try {
      proc.kill('SIGTERM')
    } catch {
      // Process may already be dead
    }

    // Force kill after 500ms
    setTimeout(() => {
      try {
        proc.kill('SIGKILL')
      } catch {
        // Ignore
      }
    }, 500)
  }

  isOpen(ssh: SshSettings): boolean {
    return this.tunnels.has(this.tunnelKey(ssh))
  }

  closeAll(): void {
    for (const [key, proc] of this.tunnels) {
      logger.debug(`[SshTunnelService] Closing tunnel ${key}`)
      try {
        proc.kill('SIGTERM')
      } catch {
        // Ignore
      }
    }
    this.tunnels.clear()
  }

  private isSshNoise(text: string): boolean {
    return (
      text.includes('Warning: Permanently added') ||
      text.includes('Connection to') ||
      text.includes('Authenticated to')
    )
  }
}
