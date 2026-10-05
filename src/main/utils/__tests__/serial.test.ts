import { describe, it, expect } from 'vitest'
import { serial } from '../serial'

describe('serial', () => {
  it('runs one job at a time in order, and a failure does not stop the next', async () => {
    const run = serial()
    const log: string[] = []
    let releaseA!: () => void
    const a = run(
      () =>
        new Promise<string>((r) => {
          log.push('a start')
          releaseA = () => r('a')
        })
    )
    const b = run(async () => {
      log.push('b start')
      throw new Error('b failed')
    })
    const c = run(async () => {
      log.push('c start')
      return 'c'
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(log).toEqual(['a start'])
    releaseA()
    expect(await a).toBe('a')
    await expect(b).rejects.toThrow('b failed')
    expect(await c).toBe('c')
    expect(log).toEqual(['a start', 'b start', 'c start'])
  })
})
