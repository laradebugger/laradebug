import type { ParsedColumnType, ColumnCategory } from '@shared/types'

export function parseColumnType(
  raw: string,
  driver?: 'mysql' | 'pgsql' | 'sqlite' | 'sqlsrv'
): ParsedColumnType {
  const lower = raw.toLowerCase().trim()

  if (!lower || (driver === 'sqlite' && lower === '')) {
    return { category: 'text', raw }
  }

  // 1. enum — enum('a','b','c')
  const enumMatch = lower.match(/^enum\s*\((.+)\)$/)
  if (enumMatch) {
    const values = enumMatch[1]
      .split(',')
      .map((v) => v.trim().replace(/^'|'$/g, ''))
    return { category: 'enum', enumValues: values, raw }
  }

  // 2. boolean — boolean, bool, tinyint(1), bit(1)
  if (
    lower === 'boolean' ||
    lower === 'bool' ||
    lower === 'tinyint(1)' ||
    lower === 'bit(1)'
  ) {
    return { category: 'boolean', raw }
  }

  // 3. json — json, jsonb
  if (lower === 'json' || lower === 'jsonb') {
    return { category: 'json', raw }
  }

  // 4. uuid — uuid, uniqueidentifier, char(36)
  if (lower === 'uuid' || lower === 'uniqueidentifier' || lower === 'char(36)') {
    return { category: 'uuid', maxLength: 36, raw }
  }

  // 5. binary — blob, binary, varbinary, bytea
  if (/^(blob|binary|varbinary|bytea|tinyblob|mediumblob|longblob)/.test(lower)) {
    return { category: 'binary', raw }
  }

  // 6. date — exact "date"
  if (lower === 'date') {
    return { category: 'date', raw }
  }

  // 7. time — time, time without time zone
  if (/^time(\s|$)/.test(lower) || lower === 'time without time zone') {
    return { category: 'time', raw }
  }

  // 8. datetime — datetime, timestamp, timestamp with/without time zone
  if (/^(datetime|timestamp)/.test(lower)) {
    return { category: 'datetime', raw }
  }

  // 9. integer — int, bigint, smallint, tinyint(N!=1), mediumint, serial
  if (/^(int|integer|bigint|smallint|mediumint|serial|bigserial|smallserial)/.test(lower)) {
    const unsigned = /unsigned/.test(lower)
    return { category: 'integer', unsigned, raw }
  }
  // tinyint with size != 1
  const tinyintMatch = lower.match(/^tinyint\((\d+)\)/)
  if (tinyintMatch && tinyintMatch[1] !== '1') {
    const unsigned = /unsigned/.test(lower)
    return { category: 'integer', unsigned, raw }
  }
  if (lower === 'tinyint') {
    const unsigned = /unsigned/.test(lower)
    return { category: 'integer', unsigned, raw }
  }

  // 10. decimal — decimal, float, double, numeric, real
  if (/^(decimal|float|double|numeric|real|money)/.test(lower)) {
    const precisionMatch = lower.match(/\((\d+),\s*(\d+)\)/)
    const result: ParsedColumnType = { category: 'decimal', raw }
    if (precisionMatch) {
      result.precision = parseInt(precisionMatch[1])
      result.scale = parseInt(precisionMatch[2])
    }
    return result
  }

  // 11. text — varchar, char, text, longtext, etc.
  if (/^(varchar|char|text|tinytext|mediumtext|longtext|character varying|character|nvarchar|nchar|ntext|citext)/.test(lower)) {
    const lengthMatch = lower.match(/\((\d+)\)/)
    const result: ParsedColumnType = { category: 'text', raw }
    if (lengthMatch) {
      result.maxLength = parseInt(lengthMatch[1])
    }
    return result
  }

  // 12. unknown — fallback
  return { category: 'unknown', raw }
}

export function getStepForScale(scale?: number): string {
  if (!scale || scale <= 0) return '1'
  return (Math.pow(10, -scale)).toFixed(scale)
}
