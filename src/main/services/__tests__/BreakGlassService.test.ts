import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { BreakGlassService, BreakGlassLog } from '../BreakGlassService'

describe('BreakGlassService', () => {
  let file: string
  let service: BreakGlassService
  const names: Record<string, string> = { '/sites/deployer': 'deployer', '/sites/shop': 'shop' }
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 5, 2, 0, 0))
    file = join(mkdtempSync(join(tmpdir(), 'ld-bg-')), 'break-glass.log')
    service = new BreakGlassService(new BreakGlassLog(file), (p) => names[p] ?? null)
  })
  afterEach(() => vi.useRealTimers())

  it('starts with nothing active', () => {
    expect(service.all()).toEqual({})
    expect(service.active('/sites/deployer')).toBeNull()
  })

  it('refuses a wrong name and other durations', () => {
    expect(() => service.start('/sites/deployer', 30, 'Deployer')).toThrow(/name/)
    expect(() => service.start('/sites/deployer', 45, 'deployer')).toThrow(/15, 30 or 60/)
    expect(() => service.start('/sites/nope', 30, 'nope')).toThrow(/project/)
    expect(service.active('/sites/deployer')).toBeNull()
  })

  it('is per project, counts down, expires on its own and says so', async () => {
    const changed: unknown[] = []
    service.on('changed', (c) => changed.push(c))
    const until = service.start('/sites/deployer', 15, 'deployer')
    expect(until).toBe(Date.now() + 15 * 60_000)
    expect(service.active('/sites/deployer')).toBe(until)
    expect(service.active('/sites/shop')).toBeNull()
    vi.advanceTimersByTime(15 * 60_000)
    expect(service.active('/sites/deployer')).toBeNull()
    expect(changed).toEqual([
      { projectPath: '/sites/deployer', until },
      { projectPath: '/sites/deployer', until: null }
    ])
    await vi.waitFor(async () => {
      const log = await new BreakGlassLog(file).read('/sites/deployer')
      expect(log.map((e) => e.kind)).toEqual(['expire', 'start'])
    })
  })

  it('extends by 15 minutes, never past 2 hours from now, and ends early', () => {
    service.start('/sites/deployer', 60, 'deployer')
    for (let i = 0; i < 10; i++) service.extend('/sites/deployer')
    expect(service.active('/sites/deployer')).toBe(Date.now() + 120 * 60_000)
    service.end('/sites/deployer')
    expect(service.active('/sites/deployer')).toBeNull()
    expect(() => service.extend('/sites/deployer')).toThrow(/not in break glass/)
  })

  it('logs actions, keeps 90 days on trim, and reports a failed write without throwing', async () => {
    const log = new BreakGlassLog(file)
    writeFileSync(
      file,
      JSON.stringify({
        at: new Date(2026, 5, 1).toISOString(),
        project: '/sites/deployer',
        kind: 'end'
      }) + '\n'
    )
    await log.trim(Date.now())
    expect(readFileSync(file, 'utf8')).toBe('')
    await service.record({
      project: '/sites/deployer',
      kind: 'ddl',
      sql: 'drop table waitlist',
      ok: true
    })
    expect((await log.read('/sites/deployer'))[0]).toMatchObject({
      kind: 'ddl',
      sql: 'drop table waitlist'
    })
    expect(await log.read('/sites/shop')).toEqual([])
    const failed: string[] = []
    const broken = new BreakGlassService(new BreakGlassLog('/nonexistent/dir/x.log'), () => 'p')
    broken.on('logFailed', (m) => failed.push(m))
    await broken.record({ project: 'p', kind: 'write', ok: true })
    expect(failed).toHaveLength(1)
  })

  it('keeps every entry when a start (which trims) and an action land at once', async () => {
    const log = new BreakGlassLog(file)
    service.start('/sites/deployer', 15, 'deployer')
    void service.record({ project: '/sites/deployer', kind: 'ddl', sql: 'drop table a', ok: true })
    service.end('/sites/deployer')
    service.start('/sites/deployer', 15, 'deployer')
    await vi.waitFor(async () => {
      expect((await log.read('/sites/deployer')).map((e) => e.kind)).toEqual([
        'start',
        'end',
        'ddl',
        'start'
      ])
    })
  })
})
