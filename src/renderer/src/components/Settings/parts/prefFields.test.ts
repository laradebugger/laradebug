import { describe, it, expect } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import PrefText from './PrefText.vue'
import PrefNumber from './PrefNumber.vue'
import { prefSaveFailed } from '../pages/usePrefSave'

describe('preference fields', () => {
  it('a text field goes back to the stored value when its save fails', async () => {
    const w = mount(PrefText, { props: { modelValue: 'stored', label: 'Command' } })
    const input = w.get('input')
    await input.setValue('typed')
    await input.trigger('blur')
    expect(w.emitted('commit')?.[0]).toEqual(['typed'])
    prefSaveFailed()
    await flushPromises()
    expect((input.element as HTMLInputElement).value).toBe('stored')
  })

  it('a number field goes back to the stored value when its save fails', async () => {
    const w = mount(PrefNumber, { props: { modelValue: 30, min: 1, max: 300, label: 'Timeout' } })
    const input = w.get('input')
    await input.setValue('45')
    await input.trigger('blur')
    expect(w.emitted('commit')?.[0]).toEqual([45])
    prefSaveFailed()
    await flushPromises()
    expect((input.element as HTMLInputElement).value).toBe('30')
  })

  it('a field still being typed in elsewhere is not touched by another field failing', async () => {
    const w = mount(PrefText, { props: { modelValue: 'stored', label: 'Command' } })
    const input = w.get('input')
    await input.trigger('focus')
    await input.setValue('half-typ')
    prefSaveFailed()
    await flushPromises()
    expect((input.element as HTMLInputElement).value).toBe('half-typ')
  })

  it('an invalid value shows the error edge instead of the input edge', async () => {
    const w = mount(PrefNumber, { props: { modelValue: 30, min: 1, max: 300, label: 'Timeout' } })
    const input = w.get('input')
    await input.setValue('999')
    await input.trigger('blur')
    expect(input.classes()).toContain('border-[var(--error-color)]')
    expect(input.classes()).not.toContain('theme-edge')
    const t = mount(PrefText, {
      props: { modelValue: 'a', label: 'X', validate: () => 'Not allowed' }
    })
    await t.get('input').setValue('b')
    await t.get('input').trigger('blur')
    expect(t.get('input').classes()).not.toContain('theme-edge')
  })
})
