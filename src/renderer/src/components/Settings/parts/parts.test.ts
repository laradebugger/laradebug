import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import PrefNumber from './PrefNumber.vue'
import PrefText from './PrefText.vue'
import PrefToggle from './PrefToggle.vue'
import PrefRow from './PrefRow.vue'

describe('PrefNumber', () => {
  it('saves a number on blur, not on input, and on Enter', async () => {
    const w = mount(PrefNumber, { props: { modelValue: 23517, min: 1, max: 65535, label: 'Port' } })
    const input = w.get('input')
    await input.setValue('1')
    await input.setValue('1000')
    expect(w.emitted('commit')).toBeUndefined()
    await input.trigger('blur')
    expect(w.emitted('commit')).toEqual([[1000]])
    await input.setValue('2000')
    await input.trigger('keydown', { key: 'Enter' })
    expect(w.emitted('commit')).toEqual([[1000], [2000]])
  })

  it('shows an error for a value out of range and saves nothing', async () => {
    const w = mount(PrefNumber, { props: { modelValue: 23517, min: 1, max: 65535, label: 'Port' } })
    await w.get('input').setValue('70000')
    await w.get('input').trigger('blur')
    expect(w.emitted('commit')).toBeUndefined()
    expect(w.get('[data-test="pref-error"]').text()).toContain('65535')
  })
})

describe('PrefText', () => {
  it('saves on blur, validates, and masks a secret when not focused', async () => {
    const w = mount(PrefText, {
      props: {
        modelValue: 'sk-ant-abc9f2',
        label: 'Key',
        secret: true,
        validate: (v: string) => (v.includes(' ') ? 'No spaces' : null)
      }
    })
    expect(w.get('input').attributes('type')).toBe('password')
    await w.get('input').trigger('focus')
    expect((w.get('input').element as HTMLInputElement).value).toBe('sk-ant-abc9f2')
    await w.get('input').setValue('bad key')
    await w.get('input').trigger('blur')
    expect(w.emitted('commit')).toBeUndefined()
    expect(w.get('[data-test="pref-error"]').text()).toBe('No spaces')
    await w.get('input').trigger('focus')
    await w.get('input').setValue('sk-new')
    await w.get('input').trigger('keydown', { key: 'Enter' })
    expect(w.emitted('commit')).toEqual([['sk-new']])
  })
})

describe('PrefToggle and PrefRow', () => {
  it('toggles with a label, and a row shows title, description and error', async () => {
    const t = mount(PrefToggle, { props: { modelValue: false, label: 'Complete as I type' } })
    await t.get('button').trigger('click')
    expect(t.emitted('update:modelValue')).toEqual([[true]])
    expect(t.get('button').attributes('aria-label')).toBe('Complete as I type')
    expect(t.get('button').attributes('aria-pressed')).toBe('false')
    const r = mount(PrefRow, {
      props: { title: 'Debugger port', description: 'Where ray() sends to', error: 'Out of range' },
      slots: { default: '<span id="c">x</span>' }
    })
    expect(r.text()).toContain('Debugger port')
    expect(r.text()).toContain('Where ray() sends to')
    expect(r.get('[data-test="pref-error"]').text()).toBe('Out of range')
    expect(r.find('#c').exists()).toBe(true)
  })
})

describe('review fixes', () => {
  it('a field still being edited commits when the dialog closes under it', async () => {
    const t = mount(PrefText, { props: { modelValue: 'a', label: 'Host' } })
    await t.get('input').trigger('focus')
    await t.get('input').setValue('db.local')
    t.unmount()
    expect(t.emitted('commit')).toEqual([['db.local']])
    const n = mount(PrefNumber, { props: { modelValue: 10, min: 1, max: 100, label: 'N' } })
    await n.get('input').setValue('42')
    n.unmount()
    expect(n.emitted('commit')).toEqual([[42]])
  })

  it('an invalid or unchanged field does not commit on close', async () => {
    const n = mount(PrefNumber, { props: { modelValue: 10, min: 1, max: 100, label: 'N' } })
    await n.get('input').setValue('400')
    n.unmount()
    expect(n.emitted('commit')).toBeUndefined()
    const t = mount(PrefText, { props: { modelValue: 'a', label: 'Host' } })
    t.unmount()
    expect(t.emitted('commit')).toBeUndefined()
  })

  it('a secret is a password field, so focusing it never shows the key', async () => {
    const t = mount(PrefText, {
      props: { modelValue: 'sk-ant-123456', label: 'Key', secret: true }
    })
    expect(t.get('input').attributes('type')).toBe('password')
  })
})
