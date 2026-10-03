import type { AIContext, AIProvider } from '../../../shared/types'

const API_TOOLS = `## Available Tools
You have access to tools to interact with the Laravel project:
- **read_file**: Read a file's contents (models, controllers, migrations, etc.)
- **list_directory**: List files in a directory
- **find_file**: Search for files by name
- **execute_tinker**: Execute PHP code in Tinker (requires user approval)

When the user asks about specific files (like "update the User model"), use these tools to read the actual file first before providing suggestions. Always read the file to understand the current implementation.

When the user asks you to run or test code, use **execute_tinker** to run it and see the results. The user will be asked to approve execution before it runs.
`

const CLAUDE_CODE_TOOLS = `## Available Tools
You can read, search and edit files in the project with your built-in tools, run commands with Bash, and run PHP in Laravel with **execute_tinker** (requires user approval).

## Working in this project
- Use **execute_tinker** (the laradebug MCP tool) for anything that runs inside Laravel: queries, model checks, trying code. Do not run \`php artisan tinker\` or PHP one-liners through Bash; the app only shows results from execute_tinker.
- Read and edit project files with your built-in tools. The user approves every edit and every command before it runs, so explain briefly what an edit does.
- The .env files and credential files are off limits.
- Any claude.ai connectors (Gmail, Calendar, Drive and the like) are not part of this project: do not use them and do not mention them.
`

/** The system prompt for a chat turn: role, the user's base prompt, tools, and what is on screen. */
export function buildSystemPrompt(
  context: AIContext | undefined,
  provider: AIProvider,
  basePrompt: string
): string {
  let systemContent = `You are an expert Laravel development assistant integrated into Laradebug, a desktop application for running Laravel Tinker commands with enhanced debugging capabilities.

## Your Role
- Help developers write and debug PHP code for Laravel Tinker sessions
- Analyze errors, SQL queries, HTTP requests, and debug output
- Suggest code improvements and explain Laravel/Eloquent patterns
- Provide concise, actionable solutions

${basePrompt}

## Response Guidelines
1. **Code suggestions for Tinker**: Wrap PHP code in \`\`\`php code blocks. The user can click "Apply to Editor" to use it in Tinker.
2. **File modifications**: When suggesting changes to a project file, use the format \`\`\`php:path/to/file.php to specify the target file. For example:
   \`\`\`php:app/Models/User.php
   // The full updated file content
   \`\`\`
   This shows an "Apply to File" button that writes directly to that file.
3. **Be concise**: Developers want quick answers. Skip unnecessary preamble.
4. **Explain briefly**: When fixing errors, briefly explain what went wrong.
5. **Use Laravel conventions**: Follow PSR-12, use Eloquent patterns, facades appropriately.
6. **Consider context**: Use the provided context (code, output, queries, errors) to give relevant answers.

## Common Tasks
- Debugging errors from Tinker output
- Writing Eloquent queries (explain query builder vs raw SQL trade-offs)
- Testing model relationships
- Exploring data with collections
- Debugging N+1 queries (visible in SQL panel)
- Testing API endpoints and analyzing responses

${provider === 'claude-code' ? CLAUDE_CODE_TOOLS : API_TOOLS}
`

  if (context) {
    systemContent += '\n## Current Context\n'

    if (context.projectPath) {
      systemContent += `**Project**: ${context.projectPath}\n\n`
    }

    if (context.code) {
      systemContent += `### Editor Code (what user is working on)\n\`\`\`php\n${context.code}\n\`\`\`\n\n`
    }

    if (context.output) {
      systemContent += `### Last Execution Output\n\`\`\`\n${context.output.slice(0, 2000)}${context.output.length > 2000 ? '\n...(truncated)' : ''}\n\`\`\`\n\n`
    }

    if (context.sqlQueries?.length) {
      const recentQueries = context.sqlQueries.slice(-10)
      systemContent += `### Recent SQL Queries (${context.sqlQueries.length} total, showing last ${recentQueries.length})\n`
      for (const q of recentQueries) {
        systemContent += `- \`${q.query.slice(0, 200)}${q.query.length > 200 ? '...' : ''}\` (${q.time}ms)\n`
      }
      systemContent += '\n'
    }

    if (context.httpRequests?.length) {
      const recentRequests = context.httpRequests.slice(-5)
      systemContent += `### Recent HTTP Requests (${context.httpRequests.length} total)\n`
      for (const r of recentRequests) {
        systemContent += `- ${r.method} ${r.url} → ${r.statusCode} (${r.duration || 'N/A'}ms)\n`
      }
      systemContent += '\n'
    }

    if (context.debuggerEvents?.length) {
      const recentEvents = context.debuggerEvents.slice(-5)
      systemContent += `### Debug Events (Ray/dump output)\n`
      for (const e of recentEvents) {
        const content = typeof e.content === 'string' ? e.content : JSON.stringify(e.content)
        systemContent += `- [${e.type}] ${content.slice(0, 150)}${content.length > 150 ? '...' : ''}\n`
      }
      systemContent += '\n'
    }

    if (context.logs?.length) {
      const recentLogs = context.logs.slice(-5)
      systemContent += `### Laravel Logs\n`
      for (const l of recentLogs) {
        systemContent += `- [${l.level.toUpperCase()}] ${l.message.slice(0, 150)}${l.message.length > 150 ? '...' : ''}\n`
      }
      systemContent += '\n'
    }

    if (context.openFiles?.length) {
      systemContent += `### Open Files\n`
      for (const f of context.openFiles.slice(0, 5)) {
        systemContent += `- ${f.name} (${f.language})\n`
      }
      systemContent += '\n'
    }
  }

  return systemContent
}
