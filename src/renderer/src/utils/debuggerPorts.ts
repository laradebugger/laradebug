/** LaraDumps always sends to this port; Ray's is the `rayPort` setting */
export const LARADUMPS_PORT = 9191

const isPort = (p: number): boolean => Number.isInteger(p) && p > 0 && p < 65536

/**
 * The ports an SSH reverse tunnel forwards so dumps from the server reach the debugger: the ones
 * the servers bound, or, before they report, the Ray port setting and LaraDumps'.
 */
export function debuggerTunnelPorts(bound: number[], rayPort: number): number[] {
  const ports = bound.length ? bound : [rayPort, LARADUMPS_PORT]
  return [...new Set(ports.filter(isPort))]
}
