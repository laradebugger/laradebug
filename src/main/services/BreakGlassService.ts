import { EventEmitter } from 'events'
import { appendFile, readFile, writeFile } from 'fs/promises'
import type { BreakGlassEntry } from '../../shared/types'

const MINUTE = 60_000
const DURATIONS = [15, 30, 60]
const MAX_AHEAD = 120 * MINUTE
const KEEP = 90 * 24 * 60 * MINUTE

/** One JSON line per entry; local only, for the postmortem */
export class BreakGlassLog {
  // A function, so the file under userData is resolved on first use, not at import
  constructor(private where: string | (() => string)) {}
  private get file(): string {
    return typeof this.where === 'string' ? this.where : this.where()
  }

  // One operation at a time: a trim rewrites the file and must not drop an append made meanwhile
  private queue: Promise<unknown> = Promise.resolve()
  private serial<T>(op: () => Promise<T>): Promise<T> {
    const next = this.queue.then(op, op)
    this.queue = next.catch(() => undefined)
    return next
  }

  append(e: BreakGlassEntry): Promise<boolean> {
    return this.serial(async () => {
      try {
        await appendFile(this.file, JSON.stringify(e) + '\n')
        return true
      } catch {
        return false
      }
    })
  }

  private async all(): Promise<BreakGlassEntry[]> {
    let text = ''
    try {
      text = await readFile(this.file, 'utf8')
    } catch {
      return []
    }
    return text
      .split('\n')
      .filter((l) => l.trim() !== '')
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as BreakGlassEntry]
        } catch {
          return []
        }
      })
  }

  async read(project: string): Promise<BreakGlassEntry[]> {
    return (await this.all()).filter((e) => e.project === project).reverse()
  }

  trim(now: number): Promise<void> {
    return this.serial(async () => {
      const keep = (await this.all()).filter((e) => now - Date.parse(e.at) < KEEP)
      try {
        await writeFile(this.file, keep.map((e) => JSON.stringify(e) + '\n').join(''))
      } catch {
        // a log that cannot be trimmed is still appended to
      }
    })
  }
}

/**
 * Per project, in memory only: quitting the app ends it. The gates ask `active()` at the moment of
 * each action, so an end or an expiry applies to the next click.
 */
export class BreakGlassService extends EventEmitter {
  private untilBy = new Map<string, { until: number; timer: ReturnType<typeof setTimeout> }>()

  constructor(
    private log: BreakGlassLog,
    private projectName: (projectPath: string) => string | null
  ) {
    super()
  }

  active(projectPath: string): number | null {
    const e = this.untilBy.get(projectPath)
    return e && e.until > Date.now() ? e.until : null
  }

  all(): Record<string, number> {
    const out: Record<string, number> = {}
    for (const [p] of this.untilBy) {
      const u = this.active(p)
      if (u) out[p] = u
    }
    return out
  }

  start(projectPath: string, minutes: number, typedName: string): number {
    const name = this.projectName(projectPath)
    if (name === null) throw new Error('Unknown project')
    if (typedName !== name) throw new Error('The typed name does not match the project name')
    if (!DURATIONS.includes(minutes)) throw new Error('Break glass lasts 15, 30 or 60 minutes')
    void this.log.trim(Date.now())
    const until = Date.now() + minutes * MINUTE
    this.set(projectPath, until)
    void this.record({ project: projectPath, kind: 'start', until })
    return until
  }

  extend(projectPath: string): number {
    const current = this.active(projectPath)
    if (current === null) throw new Error('This project is not in break glass')
    const until = Math.min(current + 15 * MINUTE, Date.now() + MAX_AHEAD)
    this.set(projectPath, until)
    void this.record({ project: projectPath, kind: 'extend', until })
    return until
  }

  end(projectPath: string): void {
    if (!this.untilBy.has(projectPath)) return
    this.clear(projectPath)
    void this.record({ project: projectPath, kind: 'end' })
  }

  async record(e: Omit<BreakGlassEntry, 'at'>): Promise<void> {
    const ok = await this.log.append({ at: new Date().toISOString(), ...e })
    if (!ok)
      this.emit('logFailed', 'The break-glass log could not be written; the action itself ran')
  }

  private set(projectPath: string, until: number): void {
    const old = this.untilBy.get(projectPath)
    if (old) clearTimeout(old.timer)
    const timer = setTimeout(() => {
      this.clear(projectPath)
      void this.record({ project: projectPath, kind: 'expire' })
    }, until - Date.now())
    timer.unref?.()
    this.untilBy.set(projectPath, { until, timer })
    this.emit('changed', { projectPath, until })
  }

  private clear(projectPath: string): void {
    const old = this.untilBy.get(projectPath)
    if (old) clearTimeout(old.timer)
    this.untilBy.delete(projectPath)
    this.emit('changed', { projectPath, until: null })
  }
}
