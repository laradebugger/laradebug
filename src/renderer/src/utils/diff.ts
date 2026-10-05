/**
 * A line diff for the assistant's edit cards: the longest common subsequence over lines, cut
 * into unified hunks. No dependency; inputs past MAX_LINES on either side are shown as a plain
 * replacement rather than an n·m table.
 */
export interface DiffLine {
  kind: 'same' | 'add' | 'del'
  text: string
  a: number | null // 1-based line in the old text
  b: number | null // 1-based line in the new text
}

export interface Hunk {
  header: string // `@@ -28,6 +28,10 @@`
  lines: DiffLine[]
}

const MAX_LINES = 3000

const split = (s: string): string[] => (s === '' ? [] : s.replace(/\n$/, '').split('\n'))

export function diffLines(a: string, b: string): DiffLine[] {
  const A = split(a)
  const B = split(b)
  if (A.length > MAX_LINES || B.length > MAX_LINES) {
    return [
      ...A.map((text, i) => ({ kind: 'del' as const, text, a: i + 1, b: null })),
      ...B.map((text, i) => ({ kind: 'add' as const, text, a: null, b: i + 1 }))
    ]
  }
  // lcs[i][j] = length of the longest common subsequence of A[i..] and B[j..]
  const lcs: Uint16Array[] = Array.from(
    { length: A.length + 1 },
    () => new Uint16Array(B.length + 1)
  )
  for (let i = A.length - 1; i >= 0; i--) {
    for (let j = B.length - 1; j >= 0; j--) {
      lcs[i][j] = A[i] === B[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) {
      out.push({ kind: 'same', text: A[i], a: i + 1, b: j + 1 })
      i++
      j++
    } else if (j < B.length && (i >= A.length || lcs[i][j + 1] > lcs[i + 1][j])) {
      // on a tie the deletion goes first, as a unified diff reads
      out.push({ kind: 'add', text: B[j], a: null, b: j + 1 })
      j++
    } else {
      out.push({ kind: 'del', text: A[i], a: i + 1, b: null })
      i++
    }
  }
  return out
}

/** Changed lines with `context` lines around them; neighbouring ranges merge. Identical text → []. */
export function hunks(lines: DiffLine[], context = 3): Hunk[] {
  const ranges: [number, number][] = []
  lines.forEach((l, idx) => {
    if (l.kind === 'same') return
    const start = Math.max(0, idx - context)
    const end = Math.min(lines.length - 1, idx + context)
    const last = ranges[ranges.length - 1]
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end)
    else ranges.push([start, end])
  })
  return ranges.map(([s, e]) => {
    const slice = lines.slice(s, e + 1)
    // The first old/new line number in the hunk, or the one after the last seen before it
    const before = lines.slice(0, s)
    const aStart =
      slice.find((l) => l.a !== null)?.a ??
      ([...before].reverse().find((l) => l.a !== null)?.a ?? 0) + 1
    const bStart =
      slice.find((l) => l.b !== null)?.b ??
      ([...before].reverse().find((l) => l.b !== null)?.b ?? 0) + 1
    const aLen = slice.filter((l) => l.kind !== 'add').length
    const bLen = slice.filter((l) => l.kind !== 'del').length
    return { header: `@@ -${aStart},${aLen} +${bStart},${bLen} @@`, lines: slice }
  })
}

export function diffStats(lines: DiffLine[]): { added: number; removed: number } {
  return {
    added: lines.filter((l) => l.kind === 'add').length,
    removed: lines.filter((l) => l.kind === 'del').length
  }
}
