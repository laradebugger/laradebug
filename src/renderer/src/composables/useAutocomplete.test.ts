import { describe, it, expect, vi } from 'vitest'
import { useAutocomplete } from './useAutocomplete'

describe('useAutocomplete', () => {
  it("asks main for a model's properties each time: main and the provider cache them for a while", async () => {
    const getModelProperties = vi.fn(async () => [])
    window.electronAPI = { getModelProperties } as never
    const a = useAutocomplete(() => '/project')
    await a.getModelProperties('App\\Models\\Invoice')
    await a.getModelProperties('App\\Models\\Invoice')
    expect(getModelProperties).toHaveBeenCalledTimes(2)
  })
})
