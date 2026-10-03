import { describe, it, expect } from 'vitest'
import { useConfirm } from './useConfirm'

describe('useConfirm', () => {
  it('shows the request while it is pending and resolves true when confirmed', async () => {
    const { current, ask, answer } = useConfirm()

    const answered = ask({ title: 'Unsaved changes', message: 'They will be lost.' })

    expect(current.value?.title).toBe('Unsaved changes')
    answer(true)
    expect(await answered).toBe(true)
    expect(current.value).toBeNull()
  })

  it('resolves false when cancelled', async () => {
    const { ask, answer } = useConfirm()

    const answered = ask({ title: 'Unsaved changes', message: 'They will be lost.' })
    answer(false)

    expect(await answered).toBe(false)
  })

  it('shows requests one after another', async () => {
    const { current, ask, answer } = useConfirm()

    const first = ask({ title: 'First', message: '' })
    const second = ask({ title: 'Second', message: '' })

    expect(current.value?.title).toBe('First')
    answer(true)
    expect(current.value?.title).toBe('Second')
    answer(false)
    expect(await first).toBe(true)
    expect(await second).toBe(false)
    expect(current.value).toBeNull()
  })

  it('ignores an answer when nothing is pending', () => {
    const { current, answer } = useConfirm()

    answer(true)

    expect(current.value).toBeNull()
  })
})
