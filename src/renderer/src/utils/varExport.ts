import { tryParseDataOnly } from './bodySniffer'

/**
 * PHP's `var_export` form, as `Log::info($array)` and `print_r`-free dumps write it:
 *
 *   array (
 *     'id' => 1,
 *     'tags' =>
 *     array (
 *       0 => 'a',
 *     ),
 *   )
 *
 * Also the short form `[ 'key' => value, ]` (ray, LaraDumps). Strings are single-quoted with `\'` and `\\` escapes; `true`, `false`, `NULL`; numbers as PHP
 * prints them (`1.0E+25`); an object is `\Foo::__set_state(array(…))`, read as a map with its
 * class under `@class`. A list (keys 0..n-1 in order) becomes an array, anything else a map.
 * Returns undefined when the text is not a var_export.
 */
export function parseVarExport(text: string): unknown {
  const p = new Parser(text)
  try {
    p.ws()
    const value = p.value()
    p.ws()
    return p.at >= p.s.length ? value : undefined
  } catch {
    return undefined
  }
}

/** A log message as data when it is one: JSON, or a var_export; otherwise null. */
export function parseLogValue(message: string): unknown | null {
  const trimmed = message.trim()
  if (!trimmed) return null
  const json = tryParseDataOnly(trimmed)
  if (json !== null && typeof json === 'object') return json
  const exported = parseVarExport(trimmed)
  return exported !== undefined && typeof exported === 'object' && exported !== null
    ? exported
    : null
}

class Parser {
  at = 0
  constructor(readonly s: string) {}

  ws(): void {
    while (this.at < this.s.length && /\s/.test(this.s[this.at])) this.at++
  }
  private fail(): never {
    throw new Error(`var_export: unexpected input at ${this.at}`)
  }
  private take(token: string): boolean {
    if (this.s.startsWith(token, this.at)) {
      this.at += token.length
      return true
    }
    return false
  }

  value(): unknown {
    this.ws()
    if (this.take('array')) {
      this.ws()
      if (!this.take('(')) this.fail()
      return this.entries(')')
    }
    // the short form ray and LaraDumps write: [ 'key' => value, ]
    if (this.take('[')) return this.entries(']')
    if (this.s[this.at] === "'") return this.string()
    if (this.take('true')) return true
    if (this.take('false')) return false
    if (this.take('NULL') || this.take('null')) return null
    const num = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(this.s.slice(this.at))
    if (num) {
      this.at += num[0].length
      return Number(num[0])
    }
    // \Foo\Bar::__set_state(array( … ))
    const obj = /^\\?([A-Za-z_][\w\\]*)::__set_state\s*\(\s*array\s*\(/.exec(this.s.slice(this.at))
    if (obj) {
      this.at += obj[0].length
      const map = this.entries(')')
      this.ws()
      if (!this.take(')')) this.fail()
      return { '@class': obj[1], ...(map as Record<string, unknown>) }
    }
    this.fail()
  }

  /** After `array (` or `[`: `key => value,` until the closer. */
  private entries(close: ')' | ']'): unknown {
    const keys: (string | number)[] = []
    const values: unknown[] = []
    for (;;) {
      this.ws()
      if (this.take(close)) break
      const key = this.s[this.at] === "'" ? this.string() : this.int()
      this.ws()
      if (!this.take('=>')) this.fail()
      values.push(this.value())
      keys.push(key)
      this.ws()
      this.take(',')
    }
    const isList = keys.every((k, i) => k === i)
    if (isList) return values
    const map: Record<string, unknown> = {}
    keys.forEach((k, i) => (map[String(k)] = values[i]))
    return map
  }

  private int(): number {
    const m = /^-?\d+/.exec(this.s.slice(this.at))
    if (!m) this.fail()
    this.at += m[0].length
    return Number(m[0])
  }

  private string(): string {
    if (this.s[this.at] !== "'") this.fail()
    this.at++
    let out = ''
    while (this.at < this.s.length) {
      const c = this.s[this.at++]
      if (c === '\\') {
        const n = this.s[this.at++]
        out += n === "'" || n === '\\' ? n : `\\${n}`
      } else if (c === "'") {
        return out
      } else {
        out += c
      }
    }
    this.fail()
  }
}
