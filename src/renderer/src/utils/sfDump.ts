import type { ValueEntry, ValueNode, ValueProp } from '@shared/types'

/**
 * Symfony VarDumper's text form (ray's model attributes, LaraDumps' and ray's nested dumps) as a
 * value tree:
 *
 *   array:2 [ "queue" => "emails"  0 => 17 ]
 *   App\Support\Collection {#5940  #items: array:3 [ … ]  +name: "x"  -secret: null }
 *
 * Read by tokens, not indentation (the cleaned HTML loses some of it). A `…N` marks a cut; an
 * object shown collapsed (`{#12 …}`) has no properties and is cut. Anything it cannot read gives
 * null: the dump is then shown as text.
 */
export function parseSfDump(text: string): ValueNode | null {
  const src = text.trim()
  if (!src) return null
  const p = new Parser(src)
  try {
    const node = p.value()
    p.ws()
    return p.at >= src.length ? node : null
  } catch {
    return null
  }
}

class Parser {
  at = 0
  constructor(readonly s: string) {}

  ws(): void {
    while (this.at < this.s.length && /\s/.test(this.s[this.at])) this.at++
  }
  private fail(): never {
    throw new Error(`sf-dump: unexpected input at ${this.at}`)
  }
  private rest(): string {
    return this.s.slice(this.at)
  }
  private take(token: string): boolean {
    if (this.s.startsWith(token, this.at)) {
      this.at += token.length
      return true
    }
    return false
  }

  value(): ValueNode {
    this.ws()
    const c = this.s[this.at]
    if (c === '"') {
      const v = this.string()
      return { t: 'string', v, len: v.length }
    }
    if (this.take('true')) return { t: 'bool', v: true }
    if (this.take('false')) return { t: 'bool', v: false }
    if (this.take('null')) return { t: 'null' }
    const num = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w\\])/.exec(this.rest())
    if (num) {
      this.at += num[0].length
      const n = Number(num[0])
      return /[.eE]/.test(num[0]) ? { t: 'float', v: n } : { t: 'int', v: n }
    }
    if (this.take('[]')) return { t: 'array', items: [], count: 0, list: true }
    const arr = /^array:(\d+)\s*\[/.exec(this.rest())
    if (arr) {
      this.at += arr[0].length
      return this.array(Number(arr[1]))
    }
    // `Class {#12`, a closure's `Closure($a) {#12`, Carbon's `Carbon @1791495876 {#12`
    const obj = /^\\?([A-Za-z_][\w\\]*(?:\([^)\n]*\))?)(?:\s+@-?\d+)?\s*\{#(\d+)/.exec(this.rest())
    if (obj) {
      this.at += obj[0].length
      return this.object(obj[1], Number(obj[2]))
    }
    this.fail()
  }

  /** After `array:N [`: `key => value` until `]`, a `…` marking a cut */
  private array(count: number): ValueNode {
    const items: ValueEntry[] = []
    let cut = false
    for (;;) {
      this.ws()
      if (this.take(']')) break
      if (this.cutMarker()) {
        cut = true
        continue
      }
      const key = this.s[this.at] === '"' ? this.string() : this.int()
      this.ws()
      if (!this.take('=>')) this.fail()
      items.push({ k: key, v: this.value() })
    }
    const list = items.every((it, i) => it.k === i)
    const node: ValueNode = { t: 'array', items, count, list }
    if (cut || items.length < count) node.cut = true
    return node
  }

  /** After `Class {#id`: `+public: v`, `#protected: v`, `-private: v` until `}` */
  private object(cls: string, id: number): ValueNode {
    const props: ValueProp[] = []
    let cut = false
    for (;;) {
      this.ws()
      if (this.take('}')) break
      if (this.cutMarker()) {
        cut = true
        continue
      }
      // a closure's `file:` and Carbon's `date:` are shown without a visibility sign
      const m = /^([+#-]?)"?([\w$]+)"?\s*:/.exec(this.rest())
      if (!m) this.fail()
      this.at += m[0].length
      const vis = m[1] === '#' ? 'protected' : m[1] === '-' ? 'private' : 'public'
      props.push({ n: m[2], vis, v: this.propValue() })
    }
    const node: ValueNode = { t: 'object', class: cls, id, props, count: props.length }
    if (cut) node.cut = true
    return node
  }

  /** A value that fills its line, else the line as text (Carbon's `date: 2026-10-08 … UTC`) */
  private propValue(): ValueNode {
    const start = this.at
    try {
      const v = this.value()
      if (/^[^\S\n]*(\n|\}|$)/.test(this.rest())) return v
    } catch {
      // not a value: the line as written
    }
    this.at = start
    this.ws()
    const end = this.s.indexOf('\n', this.at)
    const text = this.s.slice(this.at, end === -1 ? undefined : end).trim()
    this.at = end === -1 ? this.s.length : end
    return { t: 'string', v: text, len: text.length }
  }

  private cutMarker(): boolean {
    const m = /^…\d*/.exec(this.rest())
    if (!m) return false
    this.at += m[0].length
    return true
  }

  private int(): number {
    const m = /^-?\d+/.exec(this.rest())
    if (!m) this.fail()
    this.at += m[0].length
    return Number(m[0])
  }

  private string(): string {
    if (this.s[this.at] !== '"') this.fail()
    this.at++
    let out = ''
    while (this.at < this.s.length) {
      const c = this.s[this.at++]
      if (c === '\\' && (this.s[this.at] === '"' || this.s[this.at] === '\\')) {
        out += this.s[this.at++]
      } else if (c === '"') {
        return out
      } else {
        out += c
      }
    }
    this.fail()
  }
}
