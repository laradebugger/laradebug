import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { ToolRequest } from '@shared/types'
import ToolCard from './ToolCard.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useHttpStore } from '../../stores/httpStore'

const api = { readFile: vi.fn(async () => ({ content: '', editable: false })) }

function edit(over: Partial<ToolRequest> = {}): ToolRequest {
  return {
    id: 'p1',
    conversationId: 'c',
    kind: 'permission',
    toolName: 'Edit',
    canAlwaysAllow: true,
    description: 'Edit app/Models/Server.php',
    projectPath: '/proj',
    input: {
      file_path: '/proj/app/Models/Server.php',
      old_string: 'class Server\n{\n    public function sites()\n    {\n    }\n}',
      new_string:
        'class Server\n{\n    public function sites()\n    {\n    }\n\n    public function deployments()\n    {\n    }\n}'
    },
    ...over
  }
}

const runRequest: ToolRequest = {
  id: 'r1',
  conversationId: 'c',
  kind: 'run',
  toolName: 'execute_tinker',
  input: { code: '$a = 1;' },
  canAlwaysAllow: false,
  description: 'Run PHP in Tinker',
  projectPath: '/proj'
}

type Exposed = { primary: () => void }

describe('ToolCard', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    api.readFile.mockReset()
    api.readFile.mockResolvedValue({ content: '', editable: false })
    window.electronAPI = api as never
    useProjectStore().projects = [{ id: 'p1', name: 'P', path: '/proj' }] as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('shows an edit as a unified diff with its counts and the three buttons', async () => {
    const w = mount(ToolCard, { props: { request: edit(), queued: 0 } })
    await flushPromises()
    expect(w.get('[data-test="card-title"]').text()).toContain('app/Models/Server.php')
    expect(w.get('[data-test="card-stats"]').text()).toContain('+4')
    expect(w.get('[data-test="card-stats"]').text()).toContain('−0')
    expect(w.get('[data-test="card-state"]').text()).toBe('waiting')
    expect(w.findAll('[data-test="diff-add"]')).toHaveLength(4)
    expect(w.findAll('[data-test="diff-del"]')).toHaveLength(0)
    expect(w.get('[data-test="diff-hunk"]').text()).toMatch(/^@@ -/)
    await w.get('[data-test="allow"]').trigger('click')
    expect(w.emitted('allow')).toEqual([[false]])
    expect(w.get('[data-test="always"]').text()).toBe('Always for edits')
    await w.get('[data-test="always"]').trigger('click')
    expect(w.emitted('allow')![1]).toEqual([true])
    await w.get('[data-test="deny"]').trigger('click')
    expect(w.emitted('deny')).toHaveLength(1)
    ;(w.vm as unknown as Exposed).primary()
    expect(w.emitted('allow')).toHaveLength(3)
  })

  it('diffs a Write against the file on disk, and shows a new file as additions', async () => {
    api.readFile.mockResolvedValueOnce({ content: 'a\nb\n', editable: true })
    const w = mount(ToolCard, {
      props: {
        request: edit({
          toolName: 'Write',
          input: { file_path: '/proj/x.php', content: 'a\nc\n' }
        }),
        queued: 0
      }
    })
    await flushPromises()
    expect(api.readFile).toHaveBeenCalledWith('/proj/x.php')
    expect(w.findAll('[data-test="diff-del"]').map((d) => d.text())).toEqual(['b'])
    expect(w.findAll('[data-test="diff-add"]').map((d) => d.text())).toEqual(['c'])

    const n = mount(ToolCard, {
      props: {
        request: edit({
          toolName: 'Write',
          input: { file_path: '/proj/new.php', content: 'x\ny' }
        }),
        queued: 0
      }
    })
    await flushPromises()
    expect(n.get('[data-test="card-title"]').text()).toContain('new file')
    expect(n.findAll('[data-test="diff-add"]')).toHaveLength(2)
    expect(n.get('[data-test="always"]').text()).toBe('Always for edits')
  })

  it('shows a run with its captures line and highlighted code; Run code, Edit first and Deny emit', async () => {
    useSessionStore().getOrCreateSession('p1').captureSql = true
    useHttpStore().isEnabled = false
    const w = mount(ToolCard, { props: { request: runRequest, queued: 1 } })
    expect(w.get('[data-test="card-title"]').text()).toContain('Run in Tinker')
    expect(w.get('[data-test="card-captures"]').text()).toBe('captures: queries only')
    expect(w.get('[data-test="card-code"]').html()).toContain('hljs-variable')
    expect(w.get('[data-test="card-queued"]').text()).toBe('1 more waiting')
    expect(w.find('[data-test="always"]').exists()).toBe(false)
    await w.get('[data-test="run"]').trigger('click')
    expect(w.emitted('run')).toHaveLength(1)
    await w.get('[data-test="edit-first"]').trigger('click')
    expect(w.emitted('editFirst')).toHaveLength(1)
    await w.get('[data-test="deny"]').trigger('click')
    expect(w.emitted('deny')).toHaveLength(1)
    ;(w.vm as unknown as Exposed).primary()
    expect(w.emitted('run')).toHaveLength(2)
  })

  it('names the captures state from both switches', () => {
    const session = useSessionStore().getOrCreateSession('p1')
    session.captureSql = true
    useHttpStore().isEnabled = true
    expect(
      mount(ToolCard, { props: { request: runRequest, queued: 0 } })
        .get('[data-test="card-captures"]')
        .text()
    ).toBe('captures on')
    session.captureSql = false
    expect(
      mount(ToolCard, { props: { request: runRequest, queued: 0 } })
        .get('[data-test="card-captures"]')
        .text()
    ).toBe('captures: requests only')
    useHttpStore().isEnabled = false
    expect(
      mount(ToolCard, { props: { request: runRequest, queued: 0 } })
        .get('[data-test="card-captures"]')
        .text()
    ).toBe('captures off')
  })

  it('shows a Bash command, and a MultiEdit as one hunk per edit, and the session label for other tools', async () => {
    const bash = mount(ToolCard, {
      props: {
        request: edit({
          toolName: 'Bash',
          canAlwaysAllow: true,
          description: 'Run a command',
          input: { command: 'php artisan migrate', description: 'Run the migrations' }
        }),
        queued: 0
      }
    })
    expect(bash.get('[data-test="card-title"]').text()).toContain('Run a command')
    expect(bash.get('[data-test="card-code"]').text()).toBe('php artisan migrate')
    expect(bash.text()).toContain('Run the migrations')
    expect(bash.get('[data-test="always"]').text()).toBe('Always this session')

    const multi = mount(ToolCard, {
      props: {
        request: edit({
          toolName: 'MultiEdit',
          input: {
            file_path: '/proj/a.php',
            edits: [
              { old_string: 'a', new_string: 'b' },
              { old_string: 'c', new_string: 'd' }
            ]
          }
        }),
        queued: 0
      }
    })
    await flushPromises()
    expect(multi.findAll('[data-test="diff-hunk"]')).toHaveLength(2)
    expect(multi.get('[data-test="card-stats"]').text()).toContain('+2')
    expect(multi.get('[data-test="card-stats"]').text()).toContain('−2')
  })
  it('survives an edit whose strings are not strings', async () => {
    const w = mount(ToolCard, {
      props: {
        request: edit({
          toolName: 'MultiEdit',
          input: {
            file_path: '/proj/a.php',
            edits: [{ old_string: null, new_string: 'b' }, 'junk']
          }
        }),
        queued: 0
      }
    })
    await flushPromises()
    expect(w.get('[data-test="card-stats"]').text()).toContain('+1')
    expect(w.find('[data-test="allow"]').exists()).toBe(true)
  })
  describe('a write', () => {
    const write = (over: Partial<NonNullable<ToolRequest['write']>> = {}): ToolRequest => ({
      id: 'w1',
      conversationId: 'c',
      kind: 'write',
      toolName: 'database_write',
      input: {},
      canAlwaysAllow: false,
      description: 'Update deployments',
      projectPath: '/proj',
      write: {
        sql: "update deployments set status = 'pending' where id in (1, 2)",
        table: 'deployments',
        kind: 'update',
        affected: 7,
        dryRunMs: 3,
        error: null,
        notDryRun: null,
        production: null,
        stageable: true,
        breakGlass: false,
        ...over
      }
    })

    it('shows the statement, what the dry run changed, and Commit · Stage in grid · Deny', async () => {
      const w = mount(ToolCard, { props: { request: write(), queued: 0 } })
      expect(w.get('[data-test="card-title"]').text()).toContain('Update deployments')
      expect(w.get('[data-test="card-title"]').text()).toContain('dry run')
      expect(w.get('[data-test="card-code"]').text()).toContain("set status = 'pending'")
      expect(w.get('[data-test="card-dry-run"]').text()).toBe(
        'would change 7 rows · ran in a transaction and rolled back'
      )
      // not a file edit: no line counts; long SQL wraps instead of scrolling sideways
      expect(w.find('[data-test="card-stats"]').exists()).toBe(false)
      expect(w.get('[data-test="card-code"]').classes()).toContain('whitespace-pre-wrap')
      await w.get('[data-test="commit"]').trigger('click')
      expect(w.emitted('commit')).toHaveLength(1)
      await w.get('[data-test="stage"]').trigger('click')
      expect(w.emitted('stage')).toHaveLength(1)
      await w.get('[data-test="deny"]').trigger('click')
      expect(w.emitted('deny')).toHaveLength(1)
      ;(w.vm as unknown as Exposed).primary()
      expect(w.emitted('commit')).toHaveLength(2)
    })

    it('names deletes and inserts, hides Stage when the statement cannot be staged', () => {
      const del = mount(ToolCard, {
        props: { request: write({ kind: 'delete', affected: 1, stageable: false }), queued: 0 }
      })
      expect(del.get('[data-test="card-dry-run"]').text()).toContain('would delete 1 row')
      expect(del.find('[data-test="stage"]').exists()).toBe(false)
      const ins = mount(ToolCard, {
        props: { request: write({ kind: 'insert', affected: 3, stageable: false }), queued: 0 }
      })
      expect(ins.get('[data-test="card-dry-run"]').text()).toContain('would insert 3 rows')
    })

    it('says when the statement was not dry-run, and offers Commit and Deny only', () => {
      const w = mount(ToolCard, {
        props: {
          request: write({
            affected: null,
            notDryRun: 'deployments has triggers',
            stageable: false,
            breakGlass: false
          }),
          queued: 0
        }
      })
      const line = w.get('[data-test="card-dry-run"]').text()
      expect(line).toContain('not dry-run: deployments has triggers')
      expect(line).toContain('Commit runs it for real')
      expect(w.get('[data-test="card-title"]').text()).not.toContain('dry run')
      expect(w.find('[data-test="commit"]').exists()).toBe(true)
      expect(w.find('[data-test="stage"]').exists()).toBe(false)
    })

    it('marks a write on production in red, with why it counts as production', () => {
      const w = mount(ToolCard, {
        props: {
          request: write({ production: ['APP_ENV is production', 'the database is shop_prod'] }),
          queued: 0
        }
      })
      expect(w.get('[data-test="tool-card"]').classes()).toContain('card-production')
      const line = w.get('[data-test="card-production"]').text()
      expect(line).toContain('Production')
      expect(line).toContain('APP_ENV is production; the database is shop_prod')
      expect(w.get('[data-test="commit"]').text()).toContain('Commit on production')
      const local = mount(ToolCard, { props: { request: write(), queued: 0 } })
      expect(local.find('[data-test="card-production"]').exists()).toBe(false)
      expect(local.get('[data-test="tool-card"]').classes()).not.toContain('card-production')
    })

    it('tags what break glass unlocked, and shows DDL as not dry-run', () => {
      const w = mount(ToolCard, {
        props: {
          request: write({
            kind: 'ddl',
            sql: 'drop table waitlist',
            affected: null,
            notDryRun: 'DDL commits on its own',
            stageable: false,
            breakGlass: true
          }),
          queued: 0
        }
      })
      expect(w.get('[data-test="card-break-glass"]').text()).toBe('break glass')
      expect(w.get('[data-test="tool-card"]').classes()).toContain('card-production')
      expect(w.get('[data-test="card-dry-run"]').text()).toContain(
        'not dry-run: DDL commits on its own'
      )
      expect(w.find('[data-test="stage"]').exists()).toBe(false)
      expect(
        mount(ToolCard, { props: { request: write(), queued: 0 } })
          .find('[data-test="card-break-glass"]')
          .exists()
      ).toBe(false)
    })

    it('shows a failed dry run with Deny only, and ⌘↵ does nothing', () => {
      const w = mount(ToolCard, {
        props: { request: write({ affected: null, error: 'no such column: nope' }), queued: 0 }
      })
      expect(w.get('[data-test="card-dry-run"]').text()).toContain('no such column: nope')
      expect(w.find('[data-test="commit"]').exists()).toBe(false)
      expect(w.find('[data-test="stage"]').exists()).toBe(false)
      expect(w.find('[data-test="deny"]').exists()).toBe(true)
      ;(w.vm as unknown as Exposed).primary()
      expect(w.emitted('commit')).toBeUndefined()
    })
  })
})
