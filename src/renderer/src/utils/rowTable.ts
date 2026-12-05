/**
 * Pure helpers for showing a list of rows (from `valueTree.toRows`) as a table and copying it:
 * the columns, one cell's text, and the CSV and JSON the copy buttons put on the clipboard.
 */
export type Row = Record<string, unknown>

/** Every key of every row, in first-seen order. */
export function tableColumns(rows: Row[]): string[] {
  const columns: string[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key)
        columns.push(key)
      }
    }
  }
  return columns
}

/** What a cell shows: `null` as the word, a missing key as nothing, objects as JSON. */
export function cellText(value: unknown): string {
  if (value === null) return 'null'
  if (value === undefined) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** The kind of a cell, for its colour. */
export function cellKind(value: unknown): 'null' | 'number' | 'string' | 'other' {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'number' || typeof value === 'boolean') return 'number'
  if (typeof value === 'string') return 'string'
  return 'other'
}

function csvField(value: unknown): string {
  const text = value === null || value === undefined ? '' : cellText(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** RFC 4180 CSV: a header line, then one line per row; null and missing cells are empty. */
export function rowsToCsv(rows: Row[], columns: string[] = tableColumns(rows)): string {
  return [
    columns.map(csvField).join(','),
    ...rows.map((row) => columns.map((c) => csvField(row[c])).join(','))
  ].join('\n')
}

/** The rows as JSON, every column on every row (a missing key is null). */
export function rowsToJson(rows: Row[], columns: string[] = tableColumns(rows)): string {
  return JSON.stringify(
    rows.map((row) => Object.fromEntries(columns.map((c) => [c, row[c] ?? null]))),
    null,
    2
  )
}
