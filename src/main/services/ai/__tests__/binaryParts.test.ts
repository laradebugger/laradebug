import { describe, it, expect } from 'vitest'
import type { AIMessage } from '../../../../shared/types'
import { binaryParts } from '../attachments'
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
})
