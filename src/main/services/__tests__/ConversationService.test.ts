import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { ConversationService } from '../ConversationService'
import type { SavedConversation, ExecutionResult } from '../../../shared/types'

const result = (output: string): ExecutionResult => ({
  runId: 'r',
  source: { kind: 'user' },
  status: 'ok',
  resultMode: 'all',
  blocks: [],
  exception: null,
  parseError: null,
  notices: [],
  sqlQueries: [],
  httpRequests: [],
  stderr: '',
  exitCode: 0,
  executionTime: 1,
  output
})
const conv = (id: string, over: Partial<SavedConversation> = {}): SavedConversation => ({
  id,
  projectId: 'p1',
  title: 'Add x',
  createdAt: '2026-10-05T10:00:00.000Z',
  updatedAt: '2026-10-05T10:00:00.000Z',
  messages: [{ id: 'u1', role: 'user', content: 'add x', timestamp: '' }],
  toolActivity: {},
  runs: {},
  migrations: {},
  migrationsByMessage: {},
  toolGroupOpen: {},
  claudeCodeSession: null,
  ...over
})

describe('ConversationService', () => {
  let root: string
  let sessions: Map<string, string>
  let service: ConversationService
  let loaded: string[]
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ld-conv-'))
    sessions = new Map()
    loaded = []
    service = new ConversationService(root, sessions, (c) => loaded.push(c.id))
  })

  it('round-trips a conversation, lists it newest first, and takes the session id from main only', async () => {
    sessions.set('c1', 'sess-1')
    await service.save(conv('c1', { claudeCodeSession: 'forged' }))
    await service.save(
      conv('c2', {
        title: 'Later',
        updatedAt: '2026-10-05T11:00:00.000Z',
        claudeCodeSession: 'forged'
      })
    )
    expect((await service.list('p1')).map((s) => s.id)).toEqual(['c2', 'c1'])
    expect(await service.list('p1')).toContainEqual({
      id: 'c1',
      title: 'Add x',
      updatedAt: '2026-10-05T10:00:00.000Z',
      messages: 1
    })
    expect((await service.load('p1', 'c1'))?.claudeCodeSession).toBe('sess-1')
    expect((await service.load('p1', 'c2'))?.claudeCodeSession).toBeNull()
  })

  it('seeds the session map on load, so the next message resumes', async () => {
    sessions.set('c1', 'sess-1')
    await service.save(conv('c1'))
    sessions.clear()
    await service.load('p1', 'c1')
    expect(sessions.get('c1')).toBe('sess-1')
  })

  it('keeps 20 per project, dropping the least recently updated', async () => {
    for (let i = 0; i < 21; i++) {
      await service.save(
        conv(`c${i}`, { updatedAt: new Date(Date.UTC(2026, 9, 5, 0, i)).toISOString() })
      )
    }
    const ids = (await service.list('p1')).map((s) => s.id)
    expect(ids).toHaveLength(20)
    expect(ids).not.toContain('c0')
    expect(existsSync(join(root, 'p1', 'c0.json'))).toBe(false)
  })

  it('trims run results oldest first, never messages, to stay under 2 MB', async () => {
    const big = 'x'.repeat(700_000)
    await service.save(
      conv('c1', {
        messages: [
          { id: 'u1', role: 'user', content: 'a', timestamp: '' },
          { id: 'a1', role: 'assistant', content: 'b', timestamp: '' },
          { id: 'a2', role: 'assistant', content: 'c', timestamp: '' }
        ],
        runs: {
          a1: [{ runId: 'r1', code: '1', result: result(big) }],
          a2: [
            { runId: 'r2', code: '2', result: result(big) },
            { runId: 'r3', code: '3', result: result(big) }
          ]
        }
      })
    )
    expect(readFileSync(join(root, 'p1', 'c1.json'), 'utf8').length).toBeLessThanOrEqual(
      2 * 1024 * 1024
    )
    const loaded = (await service.load('p1', 'c1'))!
    expect(loaded.messages).toHaveLength(3)
    expect(loaded.runs.a1[0].result.output.length).toBeLessThanOrEqual(200)
    expect(loaded.runs.a2[1].result.output).toBe(big)
  })

  it('keeps no image or PDF bytes: their name, type, size and pages stay', async () => {
    await service.save(
      conv('c7', {
        messages: [
          {
            id: 'u1',
            role: 'user',
            content: 'what is this',
            timestamp: '',
            attachments: [
              {
                kind: 'image',
                name: 'shot.png',
                mediaType: 'image/png',
                bytes: 2048,
                data: 'AAAA'
              },
              { kind: 'pdf', name: 'spec.pdf', bytes: 4096, pages: 3, data: 'BBBB' }
            ]
          }
        ]
      })
    )
    const text = readFileSync(join(root, 'p1', 'c7.json'), 'utf8')
    expect(text).not.toContain('AAAA')
    expect(text).not.toContain('BBBB')
    const back = await service.load('p1', 'c7')
    expect(back?.messages[0].attachments).toEqual([
      { kind: 'image', name: 'shot.png', mediaType: 'image/png', bytes: 2048 },
      { kind: 'pdf', name: 'spec.pdf', bytes: 4096, pages: 3 }
    ])
  })

  it('the 2 MB trim cuts files from disk too, as it cuts project files', async () => {
    const big = (i: number) => ({
      kind: 'diskFile' as const,
      name: `log${i}.txt`,
      content: 'x'.repeat(256 * 1024),
      lines: 1,
      totalLines: 1,
      language: 'text'
    })
    await service.save(
      conv('c8', {
        messages: [
          {
            id: 'u1',
            role: 'user',
            content: 'logs',
            timestamp: '',
            attachments: Array.from({ length: 10 }, (_, i) => big(i))
          }
        ]
      })
    )
    const text = readFileSync(join(root, 'p1', 'c8.json'), 'utf8')
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(2 * 1024 * 1024)
    const back = await service.load('p1', 'c8')
    const first = back!.messages[0].attachments![0]
    expect(first.kind === 'diskFile' && first.content.length).toBe(64 * 1024)
  })

  it('refuses ids that could leave the folder', async () => {
    await expect(service.save(conv('../evil'))).rejects.toThrow(/id/)
    await expect(service.save(conv('c1', { projectId: '../p' }))).rejects.toThrow(/id/)
    await expect(service.load('p1', 'a/b')).rejects.toThrow(/id/)
    await expect(service.remove('p1', 'x'.repeat(81))).rejects.toThrow(/id/)
  })

  it('writes atomically and one save at a time', async () => {
    await Promise.all([
      service.save(conv('c1', { title: 'one' })),
      service.save(conv('c1', { title: 'two' }))
    ])
    expect(readdirSync(join(root, 'p1')).filter((f) => f.endsWith('.tmp'))).toEqual([])
    expect((await service.load('p1', 'c1'))?.title).toBe('two')
  })

  it('reads a broken file as null and drops it from the index; removes one or all', async () => {
    await service.save(conv('c1'))
    await service.save(conv('c2', { updatedAt: '2026-10-05T11:00:00.000Z' }))
    writeFileSync(join(root, 'p1', 'c1.json'), '{not json')
    expect(await service.load('p1', 'c1')).toBeNull()
    expect((await service.list('p1')).map((s) => s.id)).toEqual(['c2'])
    sessions.set('c2', 's')
    await service.remove('p1', 'c2')
    expect(sessions.has('c2')).toBe(false)
    expect(await service.list('p1')).toEqual([])
    await service.save(conv('c3'))
    await service.removeAll('p1')
    expect(await service.list('p1')).toEqual([])
  })

  it('tells main what was loaded (the migration ledger picks its cards up)', async () => {
    await service.save(conv('c1'))
    await service.load('p1', 'c1')
    expect(loaded).toEqual(['c1'])
  })

  it('measures bytes, and trims run results inside message attachments too', async () => {
    const wide = 'é'.repeat(600_000) // 1.2 MB in UTF-8, 0.6 M characters
    await service.save(
      conv('c1', {
        messages: [
          {
            id: 'u1',
            role: 'user',
            content: 'why',
            timestamp: '',
            attachments: [
              {
                kind: 'runs',
                runs: [
                  { runId: 'r1', full: true, line: 'x', result: result(wide) },
                  { runId: 'r2', full: true, line: 'y', result: result(wide) }
                ]
              }
            ]
          }
        ]
      })
    )
    const raw = readFileSync(join(root, 'p1', 'c1.json'))
    expect(raw.byteLength).toBeLessThanOrEqual(2 * 1024 * 1024)
    const loadedC = (await service.load('p1', 'c1'))!
    expect(loadedC.messages[0].content).toBe('why')
  })
})
