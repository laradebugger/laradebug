import { describe, it, expect } from 'vitest'
import { debuggerTunnelPorts, LARADUMPS_PORT } from './debuggerPorts'

describe('debuggerTunnelPorts', () => {
  it('forwards the ports the servers bound', () => {
    expect(debuggerTunnelPorts([24000, 9191], 23517)).toEqual([24000, 9191])
  })

  it('falls back to the port setting and LaraDumps when nothing is bound yet', () => {
    expect(debuggerTunnelPorts([], 24000)).toEqual([24000, LARADUMPS_PORT])
  })

  it('never forwards the same port twice', () => {
    expect(debuggerTunnelPorts([9191, 9191], 23517)).toEqual([9191])
    expect(debuggerTunnelPorts([], 9191)).toEqual([9191])
  })

  it('drops what is not a TCP port', () => {
    expect(debuggerTunnelPorts([0, -1, 70000, 1.5, 24000], 23517)).toEqual([24000])
    expect(debuggerTunnelPorts([], Number.NaN)).toEqual([LARADUMPS_PORT])
  })
})
