import { describe, it, expect, vi, beforeEach } from 'vitest'

const updater = vi.hoisted(() => ({ emitter: null as unknown as import('events').EventEmitter }))
vi.mock('electron-updater', async () => {
  const { EventEmitter } = await import('events')
  updater.emitter = new EventEmitter()
  return { autoUpdater: Object.assign(updater.emitter, { checkForUpdates: vi.fn() }) }
})
vi.mock('electron', () => ({ app: { getVersion: () => '0.0.27' }, BrowserWindow: class {} }))
vi.mock('../LoggerService', () => ({
  logger: { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() }
}))
const pending: Array<{ version: string; resolve: (r: unknown[]) => void }> = []
vi.mock('../releaseList', () => ({
  loadReleaseNotes: vi.fn(
    (o: { offered: { version: string } }) =>
      new Promise((resolve) => pending.push({ version: o.offered.version, resolve }))
  )
}))

const notes = (version: string) => [
  { version, date: null, highlights: [], added: [], improved: [], fixed: [], text: null }
]

describe('UpdateService release notes', () => {
  let service: typeof import('../UpdateService').updateService
  beforeEach(async () => {
    vi.resetModules()
    updater.emitter?.removeAllListeners()
    pending.length = 0
    service = (await import('../UpdateService')).updateService
  })

  it('a late answer for an earlier offer never replaces the newer offer', async () => {
    updater.emitter.emit('update-available', { version: '0.0.28' })
    updater.emitter.emit('update-available', { version: '0.0.29' })
    pending[1].resolve(notes('0.0.29'))
    await Promise.resolve()
    await Promise.resolve()
    pending[0].resolve(notes('0.0.28'))
    await Promise.resolve()
    await Promise.resolve()
    expect(service.getStatus().info?.version).toBe('0.0.29')
    expect(service.getStatus().releases?.[0].version).toBe('0.0.29')
  })

  it('an answer after the offer went away is dropped', async () => {
    updater.emitter.emit('update-available', { version: '0.0.28' })
    updater.emitter.emit('checking-for-update')
    pending[0].resolve(notes('0.0.28'))
    await Promise.resolve()
    await Promise.resolve()
    expect(service.getStatus().state).toBe('checking')
    expect(service.getStatus().releases).toBeUndefined()
  })
})
