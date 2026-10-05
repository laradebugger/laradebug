/**
 * Rows as RFC 4180 CSV: a UTF-8 BOM so Excel reads it, CRLF rows, a field quoted when it holds a
 * comma, a quote or a line break (quotes doubled), NULL and undefined empty, objects as JSON.
 */
export function toCsv(columns: string[], rows: Record<string, unknown>[]): string {
  const lines = [columns.map(field).join(',')]
  for (const row of rows) lines.push(columns.map((c) => field(row[c])).join(','))
  return '﻿' + lines.join('\r\n') + '\r\n'
}

function field(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
