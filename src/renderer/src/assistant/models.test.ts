import { describe, it, expect } from 'vitest'
import { pickSmallerModel, modelAfterProviderSwitch } from './models'

const listed = [
  { id: 'claude-opus-4', displayName: 'Opus 4' },
  { id: 'claude-sonnet-4-5', displayName: 'Sonnet 4.5' },
  { id: 'claude-haiku-4-5', displayName: 'Haiku 4.5' }
]

describe('pickSmallerModel', () => {
  it('picks a haiku / mini / flash model that is not the current one', () => {
    expect(pickSmallerModel(listed, 'claude-sonnet-4-5')).toBe('claude-haiku-4-5')
    expect(pickSmallerModel([{ id: 'gpt-4o' }, { id: 'gpt-4o-mini' }], 'gpt-4o')).toBe(
      'gpt-4o-mini'
    )
    expect(
      pickSmallerModel([{ id: 'gemini-2.5-pro' }, { id: 'gemini-2.5-flash' }], 'gemini-2.5-pro')
    ).toBe('gemini-2.5-flash')
  })
  it('does not mistake gemini for mini, and returns null when nothing smaller is listed', () => {
    expect(pickSmallerModel([{ id: 'gemini-2.5-pro' }], 'gemini-2.5-pro')).toBeNull()
    expect(pickSmallerModel([{ id: 'claude-haiku-4-5' }], 'claude-haiku-4-5')).toBeNull()
    expect(pickSmallerModel([], 'x')).toBeNull()
  })
})

describe('modelAfterProviderSwitch', () => {
  it('keeps a model the new provider lists, otherwise takes the first listed one', () => {
    expect(modelAfterProviderSwitch(listed, 'claude-sonnet-4-5')).toBe('claude-sonnet-4-5')
    expect(modelAfterProviderSwitch(listed, 'gpt-4o')).toBe('claude-opus-4')
  })
  it('keeps the current model when the list could not be fetched', () => {
    expect(modelAfterProviderSwitch([], 'gpt-4o')).toBe('gpt-4o')
  })
})
