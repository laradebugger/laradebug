import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { usePailStore } from './pailStore'
import { useNoticeStore } from './noticeStore'

describe('pailStore errors', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('setError raises one logs notice with a fixed id, clearError removes it', () => {
    const pail = usePailStore()
    const notices = useNoticeStore()
    pail.setError('laravel/pail is not installed')
    pail.setError('still not')
    expect(notices.notices).toHaveLength(1)
    expect(notices.notices[0]).toMatchObject({
      id: 'pail-start',
      kind: 'error',
      scope: 'logs',
      message: 'Pail did not start: still not'
    })
    pail.clearError()
    expect(notices.notices).toHaveLength(0)
  })

  it('the same failure again does not bring back a dismissed notice; a start in between does', () => {
    const pail = usePailStore()
    const notices = useNoticeStore()
    pail.setError('laravel/pail is not installed')
    notices.dismiss('pail-start')
    pail.setError('laravel/pail is not installed')
    expect(notices.notices).toHaveLength(0)
    pail.clearError()
    pail.setError('laravel/pail is not installed')
    expect(notices.notices).toHaveLength(1)
  })
})
