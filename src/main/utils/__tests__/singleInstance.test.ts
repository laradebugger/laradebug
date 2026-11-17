import { describe, it, expect, vi } from 'vitest'
import {
  claimSingleInstance,
  type SingleInstanceApp,
  type FocusableWindow
} from '../singleInstance'

function fakeApp(gotLock: boolean) {
  const handlers: Record<string, () => void> = {}
  const app: SingleInstanceApp = {
    requestSingleInstanceLock: vi.fn(() => gotLock),
    quit: vi.fn(),
    on: vi.fn((event: string, cb: () => void) => {
      handlers[event] = cb
    })
  }
  return { app, secondLaunch: () => handlers['second-instance']?.() }
}

function fakeWindow(state: { minimized?: boolean; destroyed?: boolean } = {}) {
  return {
    isDestroyed: vi.fn(() => !!state.destroyed),
    isMinimized: vi.fn(() => !!state.minimized),
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn()
  } satisfies FocusableWindow
}

describe('claimSingleInstance', () => {
  it('lets the first launch run', () => {
    const { app } = fakeApp(true)
    expect(claimSingleInstance(app, () => null)).toBe(true)
    expect(app.quit).not.toHaveBeenCalled()
  })

  it('quits a second launch', () => {
    const { app } = fakeApp(false)
    expect(claimSingleInstance(app, () => null)).toBe(false)
    expect(app.quit).toHaveBeenCalled()
    expect(app.on).not.toHaveBeenCalled()
  })

  it('brings the open window forward when the app is launched again', () => {
    const { app, secondLaunch } = fakeApp(true)
    const win = fakeWindow()
    claimSingleInstance(app, () => win)
    secondLaunch()
    expect(win.show).toHaveBeenCalled()
    expect(win.focus).toHaveBeenCalled()
    expect(win.restore).not.toHaveBeenCalled()
  })

  it('restores a minimised window first', () => {
    const { app, secondLaunch } = fakeApp(true)
    const win = fakeWindow({ minimized: true })
    claimSingleInstance(app, () => win)
    secondLaunch()
    expect(win.restore).toHaveBeenCalled()
    expect(win.focus).toHaveBeenCalled()
  })

  it('does nothing when there is no window or it is gone', () => {
    const { app, secondLaunch } = fakeApp(true)
    const gone = fakeWindow({ destroyed: true })
    claimSingleInstance(app, () => gone)
    expect(() => secondLaunch()).not.toThrow()
    expect(gone.focus).not.toHaveBeenCalled()

    const other = fakeApp(true)
    claimSingleInstance(other.app, () => null)
    expect(() => other.secondLaunch()).not.toThrow()
  })
})
