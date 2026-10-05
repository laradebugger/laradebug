import { z } from 'zod'
import { readFile, readdir } from 'fs/promises'
import { join, relative, resolve, isAbsolute } from 'path'
import type { Tool } from 'ai'
import type { ChatRun } from './events'
import type { ToolRequestOutcome } from './toolRequests'
import { summarizeRun, DECLINED_TEXT, CANCELLED_TEXT } from './runSummary'

// Files the AI may never read, by exact name
const BLACKLIST = [
  '.env',
  '.env.local',
  '.env.production',
  '.env.staging',
  '.env.testing',
  '.env.example',
  'auth.json',
  'credentials.json',
  '.git/config',
  'id_rsa',
  'id_ed25519',
  '.npmrc',
  '.pypirc'
]
// …and by substring anywhere in the path
const BLACKLIST_PATTERNS = ['secret', 'password', 'credential', 'private_key', '.pem', '.key']

export function isBlacklisted(filePath: string): boolean {
  const lower = filePath.toLowerCase()
  const name = lower.split('/').pop() || ''
  return BLACKLIST.includes(name) || BLACKLIST_PATTERNS.some((p) => lower.includes(p))
}

/** The absolute path when `target` stays inside `base`, else null. */
export function withinProject(base: string, target: string): string | null {
  const full = isAbsolute(target) ? resolve(target) : resolve(base, target)
  const rel = relative(resolve(base), full)
  if (rel === '') return full
  if (rel.startsWith('..') || isAbsolute(rel)) return null
  return full
}

export function runRequestText(outcome: ToolRequestOutcome): string {
  if (outcome.type === 'result') return summarizeRun(outcome.result)
  if (outcome.type === 'deny') return outcome.message ?? DECLINED_TEXT
  return CANCELLED_TEXT
}

/** One line for the activity row. */
export function describeToolResult(toolName: string, output: unknown): string {
  if (typeof output === 'string') return output.split('\n')[0].slice(0, 200)
  if (!output || typeof output !== 'object') return ''
  const o = output as Record<string, unknown>
  if (typeof o.error === 'string') return o.error
  switch (toolName) {
    case 'read_file':
      return `${
        String(o.content ?? '')
          .replace(/\n$/, '')
          .split('\n').length
      } lines`
    case 'list_directory':
      return `${Array.isArray(o.files) ? o.files.length : 0} entries`
    case 'find_file':
      return `${Array.isArray(o.matches) ? o.matches.length : 0} matches`
    default:
      return JSON.stringify(output).slice(0, 200)
  }
}

export const EXECUTE_TINKER_DESCRIPTION =
  'Execute PHP code in Laravel Tinker. Use this to test code, query the database, or verify implementations. The user is asked to approve before it runs; the result includes expression results, printed output, warnings, exceptions and the SQL queries that ran.'

function failure(action: string, error: unknown): { error: string } {
  return { error: `${action}: ${error instanceof Error ? error.message : 'Unknown error'}` }
}

/** `denied` collects the call ids of runs the user did not let through, for the activity row's outcome */
export function createProjectTools(
  run: ChatRun,
  projectPath: string,
  denied?: Set<string>
): Record<string, Tool> {
  return {
    read_file: {
      description:
        'Read a file from the Laravel project. Sensitive files such as .env are blocked.',
      inputSchema: z.object({
        path: z.string().describe('Relative path from the project root, e.g. "app/Models/User.php"')
      }),
      execute: async ({ path }: { path: string }) => {
        if (isBlacklisted(path)) {
          return {
            error: 'Access denied: this file contains sensitive information and cannot be read'
          }
        }
        const full = withinProject(projectPath, path)
        if (!full) return { error: 'Access denied: path outside project directory' }
        try {
          const content = await readFile(full, 'utf-8')
          return { path, content: content.slice(0, 10000) }
        } catch (error) {
          return failure('Failed to read file', error)
        }
      }
    },
    list_directory: {
      description: 'List files in a directory of the project.',
      inputSchema: z.object({ path: z.string().describe('Relative path, e.g. "app/Models"') }),
      execute: async ({ path }: { path: string }) => {
        const full = withinProject(projectPath, path)
        if (!full) return { error: 'Access denied: path outside project directory' }
        try {
          const entries = await readdir(full, { withFileTypes: true })
          return {
            path,
            files: entries.map((e) => ({
              name: e.name,
              type: e.isDirectory() ? 'directory' : 'file'
            }))
          }
        } catch (error) {
          return failure('Failed to list directory', error)
        }
      }
    },
    find_file: {
      description: 'Search for files by name in the common Laravel directories.',
      inputSchema: z.object({
        filename: z.string().describe('Name or part of a name, e.g. "User"')
      }),
      execute: async ({ filename }: { filename: string }) => {
        const dirs = [
          'app/Models',
          'app/Http/Controllers',
          'database/migrations',
          'app/Services',
          'config',
          'routes'
        ]
        const needle = filename.toLowerCase()
        const matches: string[] = []
        for (const dir of dirs) {
          try {
            for (const entry of await readdir(join(projectPath, dir), { withFileTypes: true })) {
              if (entry.isFile() && entry.name.toLowerCase().includes(needle)) {
                matches.push(`${dir}/${entry.name}`)
              }
            }
          } catch {
            // directory missing in this project
          }
        }
        return { query: filename, matches: matches.slice(0, 20) }
      }
    },
    execute_tinker: {
      description: EXECUTE_TINKER_DESCRIPTION,
      inputSchema: z.object({ code: z.string().describe('PHP code to run (no <?php tag)') }),
      execute: async ({ code }: { code: string }, { toolCallId }: { toolCallId: string }) => {
        const outcome = await run.requests.request({
          id: toolCallId,
          conversationId: run.conversationId,
          kind: 'run',
          toolName: 'execute_tinker',
          input: { code },
          canAlwaysAllow: false,
          description: 'Run PHP in Tinker',
          projectPath
        })
        if (outcome.type !== 'result') denied?.add(toolCallId)
        return runRequestText(outcome)
      }
    }
  }
}
