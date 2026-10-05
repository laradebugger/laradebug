import { mkdir, readFile, rename, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import type { ConversationSummary, ExecutionResult, SavedConversation } from '../../shared/types'

const ID = /^[A-Za-z0-9_-]{1,80}$/
const MAX = 20
const MAX_BYTES = 2 * 1024 * 1024

/** Main's Claude Code sessions by conversation id */
export interface SessionStore {
  get(id: string): string | undefined
  set(id: string, session: string): unknown
  delete(id: string): unknown
}

function checkId(id: string): void {
  if (typeof id !== 'string' || !ID.test(id)) throw new Error('Invalid conversation or project id')
}

/** A run result cut to its summary: what it was and how it ended */
function summarized(r: ExecutionResult): ExecutionResult {
  return {
    ...r,
    blocks: [],
    notices: [],
    sqlQueries: [],
    httpRequests: [],
    stderr: '',
    exception: null,
    output: (r.output.split('\n').find((l) => l.trim() !== '') ?? '').slice(0, 200)
  }
}

/**
 * Assistant threads on disk: <root>/<projectId>/<id>.json plus index.json per project, newest
 * first. One write at a time, each atomic (temp file, then rename). The Claude Code session id comes
 * from main's map, never from the renderer, and goes back into it on load.
 */
export class ConversationService {
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private root: string | (() => string),
    private sessions: SessionStore
  ) {}

  private dir(projectId: string): string {
    checkId(projectId)
    return join(typeof this.root === 'string' ? this.root : this.root(), projectId)
  }

  private serial<T>(op: () => Promise<T>): Promise<T> {
    const next = this.queue.then(op, op)
    this.queue = next.catch(() => undefined)
    return next
  }

  private async atomic(file: string, text: string): Promise<void> {
    await writeFile(`${file}.tmp`, text)
    await rename(`${file}.tmp`, file)
  }

  private async readIndex(projectId: string): Promise<ConversationSummary[]> {
    try {
      return JSON.parse(await readFile(join(this.dir(projectId), 'index.json'), 'utf8'))
    } catch {
      return []
    }
  }

  private async writeIndex(projectId: string, index: ConversationSummary[]): Promise<void> {
    const dir = this.dir(projectId)
    await mkdir(dir, { recursive: true })
    await this.atomic(join(dir, 'index.json'), JSON.stringify(index))
  }

  async list(projectId: string): Promise<ConversationSummary[]> {
    checkId(projectId)
    return this.readIndex(projectId)
  }

  async load(projectId: string, id: string): Promise<SavedConversation | null> {
    checkId(id)
    const dir = this.dir(projectId)
    try {
      const c = JSON.parse(await readFile(join(dir, `${id}.json`), 'utf8')) as SavedConversation
      if (c.claudeCodeSession) this.sessions.set(id, c.claudeCodeSession)
      return c
    } catch {
      // Unreadable or gone: it leaves the list
      await this.serial(async () => {
        await this.writeIndex(
          projectId,
          (await this.readIndex(projectId)).filter((s) => s.id !== id)
        )
      })
      return null
    }
  }

  async save(input: SavedConversation): Promise<void> {
    checkId(input.id)
    const dir = this.dir(input.projectId)
    // Read now, as the save arrives: a clear sent right after it must not empty it first
    const session = this.sessions.get(input.id) ?? null
    return this.serial(async () => {
      const c: SavedConversation = {
        ...input,
        runs: { ...input.runs },
        claudeCodeSession: session
      }
      let text = JSON.stringify(c)
      // Over the cap: run results become their summary, oldest first; messages stay
      if (text.length > MAX_BYTES) {
        const order = c.messages.map((m) => m.id).filter((id) => c.runs[id])
        outer: for (const mid of order) {
          c.runs[mid] = [...c.runs[mid]]
          for (let i = 0; i < c.runs[mid].length; i++) {
            c.runs[mid][i] = { ...c.runs[mid][i], result: summarized(c.runs[mid][i].result) }
            text = JSON.stringify(c)
            if (text.length <= MAX_BYTES) break outer
          }
        }
      }
      await mkdir(dir, { recursive: true })
      await this.atomic(join(dir, `${c.id}.json`), text)
      const summary: ConversationSummary = {
        id: c.id,
        title: c.title,
        updatedAt: c.updatedAt,
        messages: c.messages.length
      }
      const index = [summary, ...(await this.readIndex(c.projectId)).filter((s) => s.id !== c.id)]
      index.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      for (const dropped of index.slice(MAX)) {
        await rm(join(dir, `${dropped.id}.json`), { force: true })
        this.sessions.delete(dropped.id)
      }
      await this.writeIndex(c.projectId, index.slice(0, MAX))
    })
  }

  async remove(projectId: string, id: string): Promise<void> {
    checkId(id)
    const dir = this.dir(projectId)
    return this.serial(async () => {
      await rm(join(dir, `${id}.json`), { force: true })
      this.sessions.delete(id)
      await this.writeIndex(
        projectId,
        (await this.readIndex(projectId)).filter((s) => s.id !== id)
      )
    })
  }

  async removeAll(projectId: string): Promise<void> {
    const dir = this.dir(projectId)
    return this.serial(async () => {
      for (const s of await this.readIndex(projectId)) this.sessions.delete(s.id)
      await rm(dir, { recursive: true, force: true })
    })
  }
}
