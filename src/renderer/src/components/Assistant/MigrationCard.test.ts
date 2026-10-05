import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import MigrationCard from './MigrationCard.vue'
import type { MigrationCardState } from '../../stores/aiStore'

const card = (
  over: Partial<MigrationCardState> = {},
  req: Partial<MigrationCardState['request']> = {}
): MigrationCardState => ({
  id: 'm1',
  conversationId: 'c',
  projectPath: '/p',
  state: 'pending',
  path: null,
  busy: false,
  result: null,
  error: null,
  output: null,
  ...over,
  request: {
    description: 'Add last_seen_at to users',
    name: 'add_last_seen_at_to_users',
    source: '<?php\n// v2\n',
    previous: null,
    replacesFile: null,
    sql: ['alter table `users` add `last_seen_at` timestamp null'],
    previewMs: 4,
    previewNote: null,
    production: null,
    target: 'local',
    driver: 'mysql',
    held: null,
    context: { projectPath: '/p' },
    breakGlass: false,
    ...req
  }
})
const buttons = (w: ReturnType<typeof mount>) =>
  w
    .findAll('[data-test^="mig-"]')
    .filter((b) => b.element.tagName === 'BUTTON')
    .map((b) => b.attributes('data-test'))

describe('MigrationCard', () => {
  it('shows the SQL first, the PHP folded, and the MySQL note', () => {
    const w = mount(MigrationCard, { props: { card: card() } })
    expect(w.get('[data-test="migration-title"]').text()).toBe(
      'Migration · Add last_seen_at to users'
    )
    expect(w.get('[data-test="migration-sql"]').text()).toContain('alter table `users`')
    expect(w.get('[data-test="migration-php"]').element.tagName).toBe('DETAILS')
    expect(w.get('[data-test="migration-mysql"]').text()).toContain('without a transaction')
  })

  it('offers by state and environment', () => {
    expect(buttons(mount(MigrationCard, { props: { card: card() } }))).toEqual([
      'mig-writeAndMigrate',
      'mig-write',
      'mig-openInEditor',
      'mig-deny'
    ])
    const prod = card({}, { production: ['APP_ENV is production'] })
    const w = mount(MigrationCard, { props: { card: prod } })
    expect(buttons(w)).toEqual(['mig-write', 'mig-openInEditor', 'mig-deny'])
    expect(w.get('[data-test="migration-production"]').text()).toContain('APP_ENV is production')
    expect(buttons(mount(MigrationCard, { props: { card: card({}, { target: 'ssh' }) } }))).toEqual(
      ['mig-write', 'mig-openInEditor', 'mig-deny']
    )
    expect(
      buttons(
        mount(MigrationCard, {
          props: { card: card({ state: 'written', path: 'database/migrations/a.php' }) }
        })
      )
    ).toEqual(['mig-migrate', 'mig-openInEditor'])
    expect(buttons(mount(MigrationCard, { props: { card: card({ state: 'migrated' }) } }))).toEqual(
      ['mig-rollback', 'mig-openInEditor']
    )
    expect(
      buttons(mount(MigrationCard, { props: { card: card({ state: 'rolledBack' }) } }))
    ).toEqual(['mig-migrate', 'mig-openInEditor'])
    expect(
      buttons(
        mount(MigrationCard, { props: { card: card({ state: 'written' }, { production: ['x'] }) } })
      )
    ).toEqual(['mig-openInEditor'])
    const replaced = mount(MigrationCard, { props: { card: card({ state: 'replaced' }) } })
    expect(buttons(replaced)).toEqual([])
    expect(replaced.text()).toContain('Replaced by the proposal below')
    expect(buttons(mount(MigrationCard, { props: { card: card({ state: 'denied' }) } }))).toEqual(
      []
    )
  })

  it('emits the action, and disables the buttons while busy', async () => {
    const w = mount(MigrationCard, { props: { card: card() } })
    await w.get('[data-test="mig-writeAndMigrate"]').trigger('click')
    expect(w.emitted('action')).toEqual([['writeAndMigrate']])
    const busy = mount(MigrationCard, { props: { card: card({ busy: true }) } })
    expect(busy.get('[data-test="mig-write"]').attributes('disabled')).toBeDefined()
  })

  it('diffs against the previous proposal, says when it replaces a written file, and shows notes, results and errors', () => {
    const w = mount(MigrationCard, {
      props: {
        card: card(
          { error: 'Duplicate column', output: 'SQLSTATE[42S21]' },
          {
            previous: '<?php\n// v1\n',
            replacesFile: 'database/migrations/2026_10_05_101500_add_last_seen_at_to_users.php',
            previewNote:
              'this migration does more than change the schema; the preview shows only the schema SQL'
          }
        )
      }
    })
    expect(
      w.find('[data-test="diff"]').exists() || w.findComponent({ name: 'DiffView' }).exists()
    ).toBe(true)
    expect(w.get('[data-test="migration-replaces"]').text()).toContain(
      'replaces the file written earlier'
    )
    expect(w.get('[data-test="migration-note"]').text()).toContain(
      'does more than change the schema'
    )
    expect(w.get('[data-test="migration-error"]').text()).toContain('Duplicate column')
    expect(w.get('[data-test="migration-output"]').text()).toContain('SQLSTATE[42S21]')
    const done = mount(MigrationCard, {
      props: { card: card({ state: 'migrated', result: 'migrated in 12 ms' }) }
    })
    expect(done.get('[data-test="migration-result"]').text()).toBe('migrated in 12 ms')
    const empty = mount(MigrationCard, {
      props: { card: card({}, { sql: [], previewNote: 'no migrations table yet' }) }
    })
    expect(empty.get('[data-test="migration-sql"]').text()).toContain('No SQL preview')
  })

  it('keeps each button on one line and wraps the row in a narrow column', () => {
    const w = mount(MigrationCard, { props: { card: card() } })
    const button = w.get('[data-test="mig-writeAndMigrate"]')
    expect(button.classes()).toContain('whitespace-nowrap')
    expect(button.element.parentElement!.classList.contains('flex-wrap')).toBe(true)
  })

  it('asks for the preview when it was held, and says why', async () => {
    const held = card({}, { sql: [], held: 'up() does more than Schema calls on literal values' })
    const w = mount(MigrationCard, { props: { card: held } })
    expect(buttons(w)).toEqual(['mig-preview', 'mig-write', 'mig-openInEditor', 'mig-deny'])
    expect(w.get('[data-test="migration-held"]').text()).toContain('does more than Schema calls')
    await w.get('[data-test="mig-preview"]').trigger('click')
    expect(w.emitted('action')).toEqual([['preview']])
    const prod = card(
      {},
      { sql: [], production: ['APP_ENV is production'], held: 'not previewed on production' }
    )
    expect(buttons(mount(MigrationCard, { props: { card: prod } }))).toEqual([
      'mig-write',
      'mig-openInEditor',
      'mig-deny'
    ])
  })

  it('in break glass offers Write and migrate on production, and is tagged', () => {
    const w = mount(MigrationCard, {
      props: { card: card({}, { production: ['APP_ENV is production'], breakGlass: true }) }
    })
    expect(buttons(w)).toEqual(['mig-writeAndMigrate', 'mig-write', 'mig-openInEditor', 'mig-deny'])
    expect(w.get('[data-test="migration-break-glass"]').text()).toBe('break glass')
    expect(w.get('[data-test="migration-production"]').text()).toContain(
      'break glass: Migrate runs here'
    )
  })

  it('shows a card whose request ended with the app as expired, without buttons', () => {
    const w = mount(MigrationCard, { props: { card: card({ state: 'expired' }) } })
    expect(buttons(w)).toEqual([])
    expect(w.get('[data-test="migration-expired"]').text()).toContain(
      'the request ended with the app; ask again'
    )
  })
})
