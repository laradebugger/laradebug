/**
 * In-memory stand-in for electron-store. Values are cloned on the way in and
 * out, like the real store, which round-trips everything through a JSON file.
 */
const stores = new Map<string, Record<string, unknown>>()

export class MockElectronStore {
  private readonly name: string

  constructor(options: { name?: string; defaults?: Record<string, unknown> } = {}) {
    this.name = options.name ?? 'config'
    if (!stores.has(this.name)) {
      stores.set(this.name, structuredClone(options.defaults ?? {}))
    }
  }

  get(key: string, fallback?: unknown): unknown {
    const data = stores.get(this.name) ?? {}
    return key in data ? structuredClone(data[key]) : fallback
  }

  set(key: string, value: unknown): void {
    const data = stores.get(this.name) ?? {}
    data[key] = structuredClone(value)
    stores.set(this.name, data)
  }
}

/** Put a store file in place before the service under test is constructed */
export function seedStore(name: string, data: Record<string, unknown>): void {
  stores.set(name, structuredClone(data))
}

/** What is "on disk" for a store, serialized the way the real file would be */
export function readStoreFile(name: string): string {
  return JSON.stringify(stores.get(name) ?? {})
}

export function resetStores(): void {
  stores.clear()
}
