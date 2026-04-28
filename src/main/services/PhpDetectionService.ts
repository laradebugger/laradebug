import { spawn } from 'child_process'
import { existsSync, readlinkSync, realpathSync, readdirSync } from 'fs'
import { join } from 'path'
import type { DetectedPhp, DetectedPhpSource } from '../../shared/types'
import { getCachedPhpPath } from '../utils/phpResolver'

let cache: DetectedPhp[] | null = null
let inflight: Promise<DetectedPhp[]> | null = null

const VERSION_TIMEOUT_MS = 3000
const VERSION_REGEX = /PHP (\d+\.\d+\.\d+)/

interface Candidate {
  path: string
  source: DetectedPhpSource
}

function safeExists(p: string): boolean {
  try {
    return existsSync(p)
  } catch {
    return false
  }
}

function safeRealpath(p: string): string {
  try {
    return realpathSync(p)
  } catch {
    return p
  }
}

function safeReaddir(dir: string): string[] {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

function collectHerdCandidates(home: string): { candidates: Candidate[]; defaultRealPath: string | null } {
  const herdBin = join(home, 'Library', 'Application Support', 'Herd', 'bin')
  if (!safeExists(herdBin)) return { candidates: [], defaultRealPath: null }

  const candidates: Candidate[] = []
  for (const name of safeReaddir(herdBin)) {
    if (name === 'php' || !/^php\d+$/.test(name)) continue
    candidates.push({ path: join(herdBin, name), source: 'herd' })
  }

  let defaultRealPath: string | null = null
  const symlinkPath = join(herdBin, 'php')
  if (safeExists(symlinkPath)) {
    try {
      const target = readlinkSync(symlinkPath)
      defaultRealPath = safeRealpath(target.startsWith('/') ? target : join(herdBin, target))
    } catch {
      defaultRealPath = safeRealpath(symlinkPath)
    }
  }

  return { candidates, defaultRealPath }
}

function collectHomebrewCandidates(): Candidate[] {
  const candidates: Candidate[] = []
  const fixed = [
    '/opt/homebrew/bin/php',
    '/usr/local/bin/php'
  ]
  for (const p of fixed) {
    if (safeExists(p)) candidates.push({ path: p, source: 'homebrew' })
  }

  const cellars = ['/opt/homebrew/opt', '/usr/local/opt']
  for (const cellar of cellars) {
    for (const entry of safeReaddir(cellar)) {
      if (!entry.startsWith('php')) continue
      const p = join(cellar, entry, 'bin', 'php')
      if (safeExists(p)) candidates.push({ path: p, source: 'homebrew' })
    }
  }

  return candidates
}

function collectMampCandidates(): Candidate[] {
  const root = '/Applications/MAMP/bin/php'
  if (!safeExists(root)) return []
  const candidates: Candidate[] = []
  for (const entry of safeReaddir(root)) {
    const p = join(root, entry, 'bin', 'php')
    if (safeExists(p)) candidates.push({ path: p, source: 'mamp' })
  }
  return candidates
}

function collectSystemCandidate(): Candidate | null {
  return safeExists('/usr/bin/php') ? { path: '/usr/bin/php', source: 'system' } : null
}

async function findPhpOnPath(): Promise<Candidate | null> {
  if (process.platform !== 'darwin') return null
  const shell = process.env.SHELL || '/bin/zsh'

  const path = await new Promise<string | null>((resolve) => {
    let stdout = ''
    let settled = false
    const proc = spawn(shell, ['-l', '-c', 'which php'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 5000
    })
    const done = (val: string | null): void => {
      if (settled) return
      settled = true
      resolve(val)
    }
    proc.stdout?.on('data', (data) => {
      stdout += data.toString()
    })
    proc.on('close', (code) => {
      done(code === 0 && stdout.trim() ? stdout.trim() : null)
    })
    proc.on('error', () => done(null))
    setTimeout(() => done(null), 6000)
  })

  if (path && safeExists(path)) {
    return { path, source: 'path' }
  }
  return null
}

async function probeVersion(binary: string): Promise<string | null> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    const proc = spawn(binary, ['-v'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: VERSION_TIMEOUT_MS
    })
    const done = (val: string | null): void => {
      if (settled) return
      settled = true
      resolve(val)
    }
    proc.stdout?.on('data', (data) => {
      stdout += data.toString()
    })
    proc.stderr?.on('data', (data) => {
      stderr += data.toString()
    })
    proc.on('close', () => {
      const output = stdout || stderr
      const match = output.match(VERSION_REGEX)
      done(match ? match[1] : null)
    })
    proc.on('error', () => done(null))
    setTimeout(() => done(null), VERSION_TIMEOUT_MS + 500)
  })
}

function buildLabel(source: DetectedPhpSource, version: string): string {
  switch (source) {
    case 'herd':
      return `Herd PHP ${version}`
    case 'homebrew':
      return `Homebrew PHP ${version}`
    case 'mamp':
      return `MAMP PHP ${version}`
    case 'system':
      return `System PHP ${version}`
    case 'path':
      return `Shell PATH PHP ${version}`
  }
}

function sourceRank(source: DetectedPhpSource): number {
  switch (source) {
    case 'herd':
      return 0
    case 'homebrew':
      return 1
    case 'mamp':
      return 2
    case 'system':
      return 3
    case 'path':
      return 4
  }
}

function compareVersionsDesc(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

export async function discoverPhpVersions(): Promise<DetectedPhp[]> {
  if (cache) return cache
  if (inflight) return inflight

  inflight = (async () => {
    const home = process.env.HOME || ''
    const { candidates: herd, defaultRealPath: herdDefault } = collectHerdCandidates(home)
    const homebrew = collectHomebrewCandidates()
    const mamp = collectMampCandidates()
    const system = collectSystemCandidate()
    const pathBinary = await findPhpOnPath()

    const all: Candidate[] = [
      ...herd,
      ...homebrew,
      ...mamp,
      ...(system ? [system] : []),
      ...(pathBinary ? [pathBinary] : [])
    ]

    // Dedup by realpath, keeping the highest-priority source for each.
    const byReal = new Map<string, Candidate>()
    for (const cand of all) {
      const real = safeRealpath(cand.path)
      const existing = byReal.get(real)
      if (!existing || sourceRank(cand.source) < sourceRank(existing.source)) {
        byReal.set(real, cand)
      }
    }

    const probed = await Promise.all(
      Array.from(byReal.values()).map(async (cand) => {
        const version = await probeVersion(cand.path)
        if (!version) return null
        const real = safeRealpath(cand.path)
        const isDefault =
          (cand.source === 'herd' && herdDefault === real) ||
          getCachedPhpPath() === cand.path
        const detected: DetectedPhp = {
          path: cand.path,
          version,
          source: cand.source,
          label: buildLabel(cand.source, version),
          ...(isDefault ? { isDefault: true } : {})
        }
        return detected
      })
    )

    const results = probed.filter((p): p is DetectedPhp => p !== null)

    results.sort((a, b) => {
      const rankDiff = sourceRank(a.source) - sourceRank(b.source)
      if (rankDiff !== 0) return rankDiff
      return compareVersionsDesc(a.version, b.version)
    })

    cache = results
    return results
  })()

  try {
    return await inflight
  } finally {
    inflight = null
  }
}

export function clearPhpDiscoveryCache(): void {
  cache = null
  inflight = null
}
