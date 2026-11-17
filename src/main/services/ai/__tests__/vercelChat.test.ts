import { describe, it, expect, vi } from 'vitest'
import type { LanguageModelV2, LanguageModelV2StreamPart } from '@ai-sdk/provider'
import { mkdtempSync, writeFileSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { streamVercel } from '../vercelChat'
import { ToolRequests } from '../toolRequests'
import type { ChatRun } from '../events'
import type {
  AISettings,
  AIStreamChunk,
  AIStreamErrorEvent,
  ToolActivityEvent
} from '../../../../shared/types'

const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 }

type StreamCall = Parameters<LanguageModelV2['doStream']>[0]
type StreamResult = Awaited<ReturnType<LanguageModelV2['doStream']>>

// `ai/test` needs msw, which is not installed; this is the part of MockLanguageModelV2 we use
class MockModel implements LanguageModelV2 {
  readonly specificationVersion = 'v2' as const
  readonly provider = 'mock'
  readonly modelId = 'mock-model'
  readonly supportedUrls = {}
  readonly doStreamCalls: StreamCall[] = []
  constructor(private steps: StreamResult[]) {}
  async doGenerate(): Promise<never> {
    throw new Error('not used')
  }
  async doStream(options: StreamCall): Promise<StreamResult> {
    this.doStreamCalls.push(options)
    const step = this.steps[this.doStreamCalls.length - 1]
    if (!step) throw new Error('no more mock steps')
    return step
  }
}

function simulateReadableStream({ chunks }: { chunks: LanguageModelV2StreamPart[] }) {
  return new ReadableStream<LanguageModelV2StreamPart>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    }
  })
}

const settings: AISettings = {
  enabled: true,
  provider: 'anthropic',
  model: 'x',
  ollamaBaseUrl: '',
  basePrompt: '',
  autocomplete: { enabled: false, triggerDelay: 0, contextLines: 0, model: '', maxTokens: 0 },
  claudeCodePermissions: {
    modalShown: true,
    status: { documents: 'granted', downloads: 'granted', desktop: 'granted', pictures: 'granted' }
  }
}

function textStep(text: string) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: 'stream-start' as const, warnings: [] },
        { type: 'text-start' as const, id: 't' },
        { type: 'text-delta' as const, id: 't', delta: text },
        { type: 'text-end' as const, id: 't' },
        { type: 'finish' as const, finishReason: 'stop' as const, usage }
      ]
    })
  }
}

function toolStep(calls: Array<{ id: string; name: string; input: Record<string, unknown> }>) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: 'stream-start' as const, warnings: [] },
        ...calls.map((c) => ({
          type: 'tool-call' as const,
          toolCallId: c.id,
          toolName: c.name,
          input: JSON.stringify(c.input)
        })),
        { type: 'finish' as const, finishReason: 'tool-calls' as const, usage }
      ]
    })
  }
}

function errorStep(error: unknown) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: 'stream-start' as const, warnings: [] },
        { type: 'error' as const, error }
      ]
    })
  }
}

function harness(steps: ReturnType<typeof textStep>[]) {
  const chunks: AIStreamChunk[] = []
  const activity: ToolActivityEvent[] = []
  const errors: AIStreamErrorEvent[] = []
  const requests = new ToolRequests()
  const controller = new AbortController()
  const model = new MockModel(steps)
  const run: ChatRun = {
    conversationId: 'c1',
    messageId: 'm1',
    messages: [{ id: 'u1', role: 'user', content: 'hi', timestamp: '' }],
    settings,
    signal: controller.signal,
    requests,
    emit: {
      streamChunk: (c) => chunks.push(c),
      toolActivity: (a) => activity.push(a),
      streamError: (e) => errors.push(e)
    }
  }
  return { run, model, chunks, activity, errors, requests, controller }
}

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ld-ai-'))
  mkdirSync(join(dir, 'app', 'Models'), { recursive: true })
  writeFileSync(join(dir, 'app', 'Models', 'User.php'), '<?php\nclass User {}\n')
  return dir
}

describe('streamVercel', () => {
  it('feeds a tool result back and streams the final text', async () => {
    const h = harness([
      toolStep([{ id: 'call-1', name: 'read_file', input: { path: 'app/Models/User.php' } }]),
      textStep('It is a model.')
    ])

    await streamVercel(h.run, h.model, 'anthropic', project())

    expect(h.model.doStreamCalls.length).toBe(2)
    const second = h.model.doStreamCalls[1].prompt
    expect(JSON.stringify(second)).toContain('class User {}')
    expect(h.chunks.map((c) => c.delta).join('')).toBe('It is a model.')
    expect(h.chunks.at(-1)?.done).toBe(true)
    expect(h.activity.map((a) => [a.toolCallId, a.phase])).toEqual([
      ['call-1', 'call'],
      ['call-1', 'result']
    ])
    expect(h.activity[1].summary).toBe('2 lines')
    expect(h.errors).toEqual([])
  })

  it('keeps two calls to the same tool apart', async () => {
    const h = harness([
      toolStep([
        { id: 'a', name: 'read_file', input: { path: 'app/Models/User.php' } },
        { id: 'b', name: 'read_file', input: { path: '.env' } }
      ]),
      textStep('done')
    ])

    await streamVercel(h.run, h.model, 'anthropic', project())

    const results = h.activity.filter((a) => a.phase === 'result')
    expect(results.map((a) => a.toolCallId).sort()).toEqual(['a', 'b'])
    expect(results.find((a) => a.toolCallId === 'b')?.summary).toMatch(/Access denied/)
  })

  it('reports a malformed tool input as a tool error and continues', async () => {
    const h = harness([
      toolStep([{ id: 'bad', name: 'read_file', input: { nope: 1 } }]),
      textStep('sorry')
    ])

    await streamVercel(h.run, h.model, 'anthropic', project())

    expect(h.activity.some((a) => a.toolCallId === 'bad' && a.phase === 'error')).toBe(true)
    expect(h.chunks.map((c) => c.delta).join('')).toBe('sorry')
    expect(h.errors).toEqual([])
  })

  it('turns an error part into a described stream error', async () => {
    const h = harness([errorStep(new Error('connect ECONNREFUSED'))])

    await streamVercel(h.run, h.model, 'anthropic', project())

    expect(h.errors).toEqual([
      {
        conversationId: 'c1',
        error: {
          kind: 'network',
          message: 'Could not reach api.anthropic.com.',
          provider: 'anthropic'
        }
      }
    ])
    expect(h.chunks.some((c) => c.done)).toBe(false)
  })

  it('runs code through a request and tells the model the outcome', async () => {
    const h = harness([
      toolStep([{ id: 'run-1', name: 'execute_tinker', input: { code: '1 + 1' } }]),
      textStep('2')
    ])
    const seen = vi.fn()
    h.requests.on('request', seen)
    const pending = streamVercel(h.run, h.model, 'anthropic', project())
    await vi.waitFor(() => expect(seen).toHaveBeenCalled())
    expect(seen.mock.calls[0][0]).toMatchObject({ id: 'run-1', kind: 'run', conversationId: 'c1' })

    h.requests.answer('run-1', { behavior: 'deny' })
    await pending

    expect(JSON.stringify(h.model.doStreamCalls[1].prompt)).toContain(
      'The user declined to run this code.'
    )
  })

  it('marks tool results ok, a denied run denied, a bad input an error, and puts usage on the done chunk', async () => {
    const h = harness([
      toolStep([
        { id: 'r1', name: 'read_file', input: { path: 'app/Models/User.php' } },
        { id: 'run-1', name: 'execute_tinker', input: { code: '1 + 1' } },
        { id: 'bad', name: 'find_file', input: { nope: 1 } }
      ]),
      textStep('done')
    ])
    const seen = vi.fn()
    h.requests.on('request', seen)
    const pending = streamVercel(h.run, h.model, 'anthropic', project())
    await vi.waitFor(() => expect(seen).toHaveBeenCalled())
    h.requests.answer('run-1', { behavior: 'deny' })
    await pending

    const settled = h.activity.filter((a) => a.phase !== 'call')
    expect(settled.map((a) => [a.toolCallId, a.outcome]).sort()).toEqual([
      ['bad', 'error'],
      ['r1', 'ok'],
      ['run-1', 'denied']
    ])
    expect(h.chunks.at(-1)).toMatchObject({ done: true, usage: { tokens: 4 } })
  })

  it('leaves no card or spinner behind when the stream fails after a tool call', async () => {
    const h = harness([
      {
        stream: simulateReadableStream({
          chunks: [
            { type: 'stream-start' as const, warnings: [] },
            {
              type: 'tool-call' as const,
              toolCallId: 'run-9',
              toolName: 'execute_tinker',
              input: JSON.stringify({ code: '1' })
            },
            { type: 'error' as const, error: new Error('connect ECONNREFUSED') }
          ]
        })
      }
    ])
    const opened: string[] = []
    const withdrawn: string[] = []
    h.requests.on('request', (r: { id: string }) => opened.push(r.id))
    h.requests.on('withdrawn', (r: { id: string }) => withdrawn.push(r.id))

    await streamVercel(h.run, h.model, 'anthropic', project())

    expect(h.errors[0].error.kind).toBe('network')
    // Whether or not the SDK started the tool, no card is left waiting for an answer…
    expect(withdrawn.sort()).toEqual(opened.sort())
    // …and the call's row ends as not run, so its spinner stops
    const rows = h.activity.filter((a) => a.toolCallId === 'run-9')
    expect(rows.at(-1)).toMatchObject({ phase: 'error', outcome: 'error' })
    expect(rows.at(-1)?.summary).toMatch(/not run/i)
  })

  it('emits neither done nor an error once the user stopped the turn', async () => {
    const h = harness([textStep('too late')])
    h.controller.abort()

    await streamVercel(h.run, h.model, 'anthropic', project())

    expect(h.chunks.some((c) => c.done)).toBe(false)
    expect(h.errors).toEqual([])
  })

  it('adds the database tools when the run carries a database context', async () => {
    const h = harness([textStep('x')])
    const names = (calls: typeof h.model.doStreamCalls) =>
      ((calls.at(-1)?.tools ?? []) as { name: string }[]).map((t) => t.name).sort()
    await streamVercel(h.run, h.model, 'anthropic', project())
    expect(names(h.model.doStreamCalls)).not.toContain('database_query')
    const h2 = harness([textStep('x')])
    h2.run.database = { projectPath: '/proj' }
    h2.run.db = { describe: vi.fn(), query: vi.fn() } as never
    await streamVercel(h2.run, h2.model, 'anthropic', project())
    expect(
      ((h2.model.doStreamCalls[0].tools ?? []) as { name: string }[]).map((t) => t.name).sort()
    ).toEqual([
      'database_describe',
      'database_query',
      'database_write',
      'execute_tinker',
      'find_file',
      'list_directory',
      'read_file'
    ])
  })

  it('sends no tools without a project path', async () => {
    const h = harness([textStep('hello')])
    await streamVercel(h.run, h.model, 'anthropic', undefined)
    expect(h.model.doStreamCalls[0].tools ?? []).toEqual([])
  })

  it('sends the context block inside the user message and keeps the system prompt static', async () => {
    const model = new MockModel([textStep('ok')])
    const chunks: AIStreamChunk[] = []
    const requests = new ToolRequests()
    const run: ChatRun = {
      conversationId: 'c1',
      messageId: 'm1',
      settings,
      signal: new AbortController().signal,
      requests,
      messages: [
        {
          id: 'u1',
          role: 'user',
          content: 'why?',
          timestamp: '',
          attachments: [{ kind: 'code', text: '$a = 1;', lines: 1, hash: 'h' }]
        }
      ],
      emit: { streamChunk: (c) => chunks.push(c), toolActivity: () => {}, streamError: () => {} }
    }
    await streamVercel(run, model, 'anthropic', undefined)
    const prompt = model.doStreamCalls[0].prompt
    const system = prompt.find((p) => p.role === 'system')!
    expect(String(system.content)).not.toContain('Current Context')
    expect(String(system.content)).toContain('[query 1]')
    const user = prompt.find((p) => p.role === 'user')!
    const text = (user.content as Array<{ type: string; text?: string }>)
      .map((c) => c.text ?? '')
      .join('')
    expect(text).toMatch(/^<context>[\s\S]*```php\n\$a = 1;\n```[\s\S]*<\/context>\n\nwhy\?$/)
  })
})
