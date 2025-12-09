import { spawn } from 'child_process'
import { EventEmitter } from 'events'

export interface ExecutionResult {
  success: boolean
  output: string
  error?: string
  executionTime: number
}

interface TinkerSession {
  id: string
  projectPath: string
  variables: Map<string, string> // Store variable declarations for persistence
}

export class TinkerService extends EventEmitter {
  private sessions: Map<string, TinkerSession> = new Map()
  private readonly TIMEOUT_MS = 30000

  async startSession(projectPath: string): Promise<string> {
    const sessionId = crypto.randomUUID()

    const session: TinkerSession = {
      id: sessionId,
      projectPath,
      variables: new Map()
    }

    this.sessions.set(sessionId, session)
    return sessionId
  }

  async execute(sessionId: string, code: string): Promise<ExecutionResult> {
    const session = this.sessions.get(sessionId)

    if (!session) {
      return {
        success: false,
        output: '',
        error: 'Session not found',
        executionTime: 0
      }
    }

    const startTime = Date.now()

    return new Promise((resolve) => {
      // Use --execute flag for simpler, more reliable execution
      const childProc = spawn('php', ['artisan', 'tinker', `--execute=${code}`], {
        cwd: session.projectPath,
        env: {
          ...globalThis.process.env,
          COLUMNS: '200'
        }
      })

      let stdout = ''
      let stderr = ''

      childProc.stdout?.on('data', (data) => {
        const str = data.toString()
        stdout += str
        this.emit('output', sessionId, str)
      })

      childProc.stderr?.on('data', (data) => {
        const str = data.toString()
        stderr += str
        this.emit('error', sessionId, str)
      })

      childProc.on('close', (code) => {
        const executionTime = Date.now() - startTime

        if (code === 0) {
          resolve({
            success: true,
            output: stdout.trim(),
            executionTime
          })
        } else {
          resolve({
            success: false,
            output: stdout.trim(),
            error: stderr.trim() || `Process exited with code ${code}`,
            executionTime
          })
        }
      })

      childProc.on('error', (err) => {
        resolve({
          success: false,
          output: '',
          error: err.message,
          executionTime: Date.now() - startTime
        })
      })

      // Timeout handler
      setTimeout(() => {
        if (!childProc.killed) {
          childProc.kill()
          resolve({
            success: false,
            output: stdout.trim(),
            error: 'Execution timeout',
            executionTime: Date.now() - startTime
          })
        }
      }, this.TIMEOUT_MS)
    })
  }

  async stopSession(sessionId: string): Promise<void> {
    this.sessions.delete(sessionId)
  }

  isSessionActive(sessionId: string): boolean {
    return this.sessions.has(sessionId)
  }

  getActiveSessions(): string[] {
    return Array.from(this.sessions.keys())
  }

  async stopAllSessions(): Promise<void> {
    this.sessions.clear()
  }
}
