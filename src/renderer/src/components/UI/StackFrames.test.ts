import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import StackFrames from './StackFrames.vue'

const frame = (file: string, isVendor: boolean) => ({ file, line: 1, call: 'x', isVendor })

describe('StackFrames', () => {
  it('folds vendor frames behind a toggle when there are app frames', () => {
    const w = mount(StackFrames, {
      props: { frames: [frame('/app/A.php', false), frame('/p/vendor/B.php', true)] }
    })
    expect(w.findAll('[data-test="stack-frame"]')).toHaveLength(1)
    expect(w.text()).toContain('Show 1 vendor frame')
  })

  it("shows every frame when none is the app's (a trace from a terminal Tinker)", () => {
    const w = mount(StackFrames, {
      props: { frames: [frame('/p/vendor/A.php', true), frame('/p/vendor/B.php', true)] }
    })
    expect(w.findAll('[data-test="stack-frame"]')).toHaveLength(2)
    expect(w.text()).toContain('Hide 2 vendor frames')
  })
})
