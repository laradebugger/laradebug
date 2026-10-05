import { describe, it, expect } from 'vitest'
import { buildSystemPrompt } from '../systemPrompt'

describe('buildSystemPrompt', () => {
  it('tells the model what the user can do with a php block, and to return whole code for a change', () => {
    for (const provider of ['anthropic', 'claude-code'] as const) {
      const prompt = buildSystemPrompt(provider, '')
      expect(prompt).toMatch(/Insert.*Replace.*Run/s)
      expect(prompt).toMatch(/complete updated code/i)
    }
  })
  it('names the database tools and their bounds', () => {
    for (const provider of ['anthropic', 'claude-code'] as const) {
      const prompt = buildSystemPrompt(provider, '')
      expect(prompt).toContain('database_describe')
      expect(prompt).toContain('database_query')
      expect(prompt).toMatch(/50 rows/)
      expect(prompt).toContain('database_write')
      expect(prompt).not.toContain('Writes are not available here yet')
    }
  })

  it('sends schema changes to propose_migration on every provider', () => {
    for (const provider of ['anthropic', 'claude-code'] as const) {
      const prompt = buildSystemPrompt(provider, '')
      expect(prompt).toContain('propose_migration')
      expect(prompt).not.toContain('Schema changes go in a migration file, never in SQL.')
    }
  })

  it('lets break glass run one DDL statement as SQL', () => {
    expect(buildSystemPrompt('anthropic', '')).toMatch(/unless the context says break glass is on/)
  })
})
