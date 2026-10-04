import { describe, it, expect } from 'vitest'
import type { HttpRequest } from '@shared/types'
import { buildCurl, buildReplayCode, phpString } from './replay'

function request(over: Partial<HttpRequest> = {}): HttpRequest {
  return {
    id: 'r',
    timestamp: '2026-10-04T10:00:00Z',
    method: 'POST',
    url: "https://api.test/items?q=it's",
    requestHeaders: { Accept: 'application/json', Host: 'api.test', 'Content-Length': '12' },
    requestBody: '{"name":"it\'s \\\\ ok"}',
    statusCode: 201,
    responseHeaders: { 'content-type': 'application/json' },
    responseBody: '{}',
    duration: 10,
    error: null,
    ...over
  }
}

describe('replay', () => {
  it('escapes quotes and backslashes in the PHP literal', () => {
    expect(phpString("it's \\ ok")).toBe("'it\\'s \\\\ ok'")
  })

  it('builds a visible Http call with headers and body, dropping Host and Content-Length', () => {
    const code = buildReplayCode(request())
    expect(code).toBe(
      [
        'Illuminate\\Support\\Facades\\Http::withHeaders([',
        "    'Accept' => 'application/json',",
        "])->withBody('{\"name\":\"it\\'s \\\\\\\\ ok\"}', 'application/json')->send('POST', 'https://api.test/items?q=it\\'s');"
      ].join('\n')
    )
  })

  it('omits the body for a request without one', () => {
    const code = buildReplayCode(request({ method: 'GET', requestBody: null, requestHeaders: {} }))
    expect(code).toBe(
      "Illuminate\\Support\\Facades\\Http::send('GET', 'https://api.test/items?q=it\\'s');"
    )
  })

  it('shell-quotes a body with a single quote', () => {
    expect(buildCurl(request())).toBe(
      "curl -X POST 'https://api.test/items?q=it'\\''s' -H 'Accept: application/json' --data-raw '{\"name\":\"it'\\''s \\\\ ok\"}'"
    )
  })
})
