import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ProposalCard from './ProposalCard.vue'

const proposal = {
  ask: 'also show the name',
  explanation: 'Adds a join to sites.',
  sql: 'select d.id, s.name\nfrom deployments d\njoin sites s on s.id = d.site_id',
  at: '2026-10-05T12:00:00Z'
}

describe('ProposalCard', () => {
  it('shows the explanation and the SQL as a diff against the editor, with the three buttons', async () => {
    const w = mount(ProposalCard, {
      props: { proposal, current: 'select d.id\nfrom deployments d' },
      attachTo: document.body
    })
    expect(w.get('[data-test="proposal-explanation"]').text()).toBe('Adds a join to sites.')
    expect(w.findAll('[data-test="diff-add"]').map((l) => l.text())).toEqual([
      'select d.id, s.name',
      'join sites s on s.id = d.site_id'
    ])
    expect(w.findAll('[data-test="diff-del"]').map((l) => l.text())).toEqual(['select d.id'])
    await w.get('[data-test="proposal-apply-run"]').trigger('click')
    expect(w.emitted('applyRun')).toEqual([[proposal.sql]])
    await w.get('[data-test="proposal-apply"]').trigger('click')
    expect(w.emitted('apply')).toEqual([[proposal.sql]])
    await w.get('[data-test="proposal-dismiss"]').trigger('click')
    expect(w.emitted('dismiss')).toHaveLength(1)
    w.unmount()
  })

  it('answers ⌘↵ and ⎋ while it has focus', async () => {
    const w = mount(ProposalCard, { props: { proposal, current: '' }, attachTo: document.body })
    const root = w.get('[data-test="proposal-card"]')
    await root.trigger('keydown', { key: 'Enter', metaKey: true })
    expect(w.emitted('applyRun')).toHaveLength(1)
    await root.trigger('keydown', { key: 'Escape' })
    expect(w.emitted('dismiss')).toHaveLength(1)
    w.unmount()
  })

  it('shows the text alone, without Apply, when there is no query', () => {
    const w = mount(ProposalCard, {
      props: { proposal: { ...proposal, sql: null, explanation: 'Cannot.' }, current: 'select 1' }
    })
    expect(w.text()).toContain('Cannot.')
    expect(w.find('[data-test="proposal-apply"]').exists()).toBe(false)
    expect(w.find('[data-test="proposal-apply-run"]').exists()).toBe(false)
    expect(w.find('[data-test="proposal-dismiss"]').exists()).toBe(true)
  })
})
