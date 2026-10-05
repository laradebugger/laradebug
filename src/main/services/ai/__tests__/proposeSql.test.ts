import { describe, it, expect } from 'vitest'
import { buildProposalMessages, parseProposal } from '../proposeSql'

const request = {
  sql: 'select * from deployments d where d.status = ?',
  ask: 'also show the site name',
  driver: 'mysql',
  tables: [
    {
      table: 'deployments',
      columns: [
        { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true },
        { name: 'site_id', type: 'int', nullable: false, default: null, isPrimary: false }
      ],
      foreignKeys: [{ column: 'site_id', referencedTable: 'sites', referencedColumn: 'id' }],
      rowCount: 1284,
      timestamps: []
    }
  ],
  earlier: [{ ask: 'only failed ones', sql: "select * from deployments where status = 'failed'" }]
}

describe('buildProposalMessages', () => {
  it('asks for one line and one fence, with the schema, the query, the earlier asks and the dialect', () => {
    const [system, user] = buildProposalMessages(request)
    expect(system.role).toBe('system')
    expect(system.content).toMatch(/one line/i)
    expect(system.content).toMatch(/exactly one ```sql/i)
    expect(system.content).toContain('mysql')
    expect(user.role).toBe('user')
    expect(user.content).toContain('## Table deployments (1284 rows)')
    expect(user.content).toContain('site_id int → sites.id')
    expect(user.content).toContain('select * from deployments d where d.status = ?')
    expect(user.content).toContain('only failed ones')
    expect(user.content.trim().endsWith('also show the site name')).toBe(true)
  })
})

describe('parseProposal', () => {
  it('takes the explanation line and the first sql fence', () => {
    expect(
      parseProposal(
        'Adds a join.\n\n```sql\nselect s.name from deployments d join sites s on s.id = d.site_id\n```\n\nextra\n```sql\nselect 2\n```'
      )
    ).toEqual({
      explanation: 'Adds a join.',
      sql: 'select s.name from deployments d join sites s on s.id = d.site_id'
    })
  })

  it('accepts a bare fence, an explanation after the fence, and bounds the explanation', () => {
    expect(parseProposal('```\nselect 1\n```\nBecause.')).toEqual({
      explanation: 'Because.',
      sql: 'select 1'
    })
    const long = 'x'.repeat(300)
    expect(parseProposal(`${long}\n\`\`\`sql\nselect 1\n\`\`\``).explanation).toHaveLength(201)
  })

  it('returns no sql when there is no fence or an empty one', () => {
    expect(parseProposal('I cannot help with that.')).toEqual({
      explanation: 'I cannot help with that.',
      sql: null
    })
    expect(parseProposal('Nothing.\n```sql\n\n```')).toEqual({ explanation: 'Nothing.', sql: null })
  })
})
