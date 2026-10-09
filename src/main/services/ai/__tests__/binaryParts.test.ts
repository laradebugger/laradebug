import { describe, it, expect } from 'vitest'
import type { AIMessage } from '../../../../shared/types'
import { binaryParts, withinBinaryBudget, renderUserMessage } from '../attachments'
import { toModelMessages } from '../vercelChat'
import { buildPrompt } from '../claudeCodeChat'

const user = (
  content: string,
  attachments: AIMessage['attachments'] = [],
  id = 'u1'
): AIMessage => ({
  id,
  role: 'user',
  content,
  timestamp: '',
  attachments
})
const image = {
  kind: 'image' as const,
  name: 'shot.png',
  mediaType: 'image/png' as const,
  bytes: 3,
  data: 'AAAA'
}
const pdf = { kind: 'pdf' as const, name: 'spec.pdf', bytes: 3, pages: 2, data: 'BBBB' }

describe('images and PDFs to the model', () => {
  it('binaryParts: the images and PDFs that still carry their bytes', () => {
    expect(
      binaryParts(user('x', [image, pdf, { ...image, name: 'kept.png', data: undefined }]))
    ).toEqual([image, pdf])
    expect(binaryParts(user('x'))).toEqual([])
  })

  it('Vercel providers: the text, then an image part and a file part', () => {
    const [, msg] = toModelMessages([user('what is this', [image, pdf])], 'sys')
    expect(msg.role).toBe('user')
    const parts = msg.content as unknown as Array<Record<string, unknown>>
    expect(parts[0]).toMatchObject({ type: 'text' })
    expect(parts[0].text as string).toContain('what is this')
    expect(parts[1]).toMatchObject({ type: 'image', mediaType: 'image/png' })
    expect(Buffer.from(parts[1].image as Uint8Array).toString('base64')).toBe('AAAA')
    expect(parts[2]).toMatchObject({
      type: 'file',
      mediaType: 'application/pdf',
      filename: 'spec.pdf'
    })
    expect(Buffer.from(parts[2].data as Uint8Array).toString('base64')).toBe('BBBB')
    // without binaries: a string, as before
    expect(toModelMessages([user('hi')], 'sys')[1].content).toBeTypeOf('string')
  })

  it('Claude Code: a string as before, or one user message with image and document blocks', async () => {
    expect(buildPrompt([user('hi')], null)).toBeTypeOf('string')
    const prompt = buildPrompt(
      [
        user('first', [{ ...image, name: 'old.png' }], 'u0'),
        { id: 'a', role: 'assistant', content: 'ok', timestamp: '' },
        user('now', [image, pdf])
      ],
      'sess-1'
    )
    expect(typeof prompt).not.toBe('string')
    const messages: unknown[] = []
    for await (const m of prompt as AsyncIterable<unknown>) messages.push(m)
    expect(messages).toHaveLength(1)
    const m = messages[0] as {
      type: string
      message: { role: string; content: Array<Record<string, unknown>> }
    }
    expect(m.type).toBe('user')
    expect(m.message.role).toBe('user')
    const [text, img, doc] = m.message.content
    expect(text).toMatchObject({ type: 'text' })
    expect(text.text as string).toContain('now')
    expect(img).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: 'AAAA' }
    })
    expect(doc).toEqual({
      type: 'document',
      source: { type: 'base64', media_type: 'application/pdf', data: 'BBBB' }
    })
    // only this message's files: a resumed session has the earlier ones
    expect(m.message.content).toHaveLength(3)
  })

  it('the model is never told about an image or PDF it cannot see', () => {
    const kept = user('this?', [
      { ...image, data: undefined },
      { ...pdf, data: undefined }
    ])
    const text = renderUserMessage(kept)
    expect(text).toContain('## Image shot.png (not available to you now: you cannot see it)')
    expect(text).toContain('## PDF spec.pdf (not available to you now: you cannot see it)')
    expect(renderUserMessage(user('this?', [image]))).toContain('## Image shot.png (attached)')
  })

  it('files are resent newest first within the budget; older ones become a line', () => {
    const big = (name: string, mb: number) => ({
      ...pdf,
      name,
      bytes: mb * 1024 * 1024,
      data: 'A'.repeat(Math.round((mb * 1024 * 1024 * 4) / 3))
    })
    const messages = [
      user('one', [big('a.pdf', 9)], 'u1'),
      user('two', [big('b.pdf', 9)], 'u2'),
      user('three', [big('c.pdf', 9)], 'u3')
    ]
    const sent = withinBinaryBudget(messages, 20 * 1024 * 1024)
    expect(sent.map((m) => binaryParts(m).map((f) => f.name))).toEqual([[], ['b.pdf'], ['c.pdf']])
    // the original thread keeps its bytes
    expect(binaryParts(messages[0])).toHaveLength(1)
    const parts = toModelMessages(messages, 'sys')
      .filter((m) => m.role === 'user')
      .map((m) => (typeof m.content === 'string' ? 0 : m.content.length - 1))
    expect(parts).toEqual([0, 1, 1])
  })

  it('Claude Code without a session: earlier files in the transcript are lines the model cannot see', async () => {
    const prompt = buildPrompt(
      [
        user('first', [{ ...image, name: 'old.png' }], 'u0'),
        { id: 'a', role: 'assistant', content: 'ok', timestamp: '' },
        user('now', [pdf])
      ],
      null
    )
    const messages: unknown[] = []
    for await (const m of prompt as AsyncIterable<unknown>) messages.push(m)
    const content = (messages[0] as { message: { content: Array<Record<string, unknown>> } })
      .message.content
    expect(content[0].text as string).toContain('## Image old.png (not available to you now')
    expect(content.slice(1).map((c) => c.type)).toEqual(['document'])
  })
})
