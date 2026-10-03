import { describe, it, expect } from 'vitest'
import { isAppUrl, isSafeExternalUrl } from '../navigation'

describe('isSafeExternalUrl', () => {
  it('allows web and mail links', () => {
    expect(isSafeExternalUrl('https://laravel.com/docs')).toBe(true)
    expect(isSafeExternalUrl('http://localhost:8000')).toBe(true)
    expect(isSafeExternalUrl('mailto:someone@example.com')).toBe(true)
  })

  it('rejects local files, scripts and app-specific schemes', () => {
    expect(isSafeExternalUrl('file:///etc/hosts')).toBe(false)
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeExternalUrl('vscode://file/etc/hosts')).toBe(false)
    expect(isSafeExternalUrl('smb://server/share')).toBe(false)
  })

  it('rejects text that is not a URL', () => {
    expect(isSafeExternalUrl('not a url')).toBe(false)
    expect(isSafeExternalUrl('')).toBe(false)
  })
})

describe('isAppUrl', () => {
  const devApp = 'http://localhost:5173'
  const builtApp =
    'file:///Applications/Laradebug.app/Contents/Resources/app.asar/out/renderer/index.html'

  it('recognises the app page, with or without a hash or query', () => {
    expect(isAppUrl('http://localhost:5173/', devApp)).toBe(true)
    expect(isAppUrl('http://localhost:5173/#settings', devApp)).toBe(true)
    expect(isAppUrl(`${builtApp}?x=1`, builtApp)).toBe(true)
  })

  it('rejects other sites', () => {
    expect(isAppUrl('https://example.com/', devApp)).toBe(false)
    expect(isAppUrl('http://localhost:5173.example.com/', devApp)).toBe(false)
    expect(isAppUrl('http://localhost:9999/', devApp)).toBe(false)
  })

  it('rejects other local files', () => {
    expect(isAppUrl('file:///etc/hosts', builtApp)).toBe(false)
    expect(isAppUrl('file:///Applications/Other.app/index.html', builtApp)).toBe(false)
  })

  it('rejects text that is not a URL', () => {
    expect(isAppUrl('not a url', devApp)).toBe(false)
  })
})
