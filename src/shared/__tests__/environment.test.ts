import { describe, it, expect } from 'vitest'
import { assessEnvironment } from '../environment'

const local = { appEnv: 'local', host: '127.0.0.1', database: 'shop' }

describe('assessEnvironment', () => {
  it('takes a local project with a local database as not production', () => {
    expect(assessEnvironment(local)).toEqual({ name: 'local', production: false, reasons: [] })
    expect(assessEnvironment({ ...local, appEnv: 'staging' }).production).toBe(false)
  })

  it('gates on APP_ENV', () => {
    for (const appEnv of ['production', 'prod', 'Production']) {
      const a = assessEnvironment({ ...local, appEnv })
      expect(a.production, appEnv).toBe(true)
      expect(a.reasons).toEqual([`APP_ENV is ${appEnv}`])
    }
  })

  it('gates on the database: a host or database name that says prod', () => {
    expect(assessEnvironment({ ...local, host: 'db-prod.internal' }).reasons).toEqual([
      'the database host is db-prod.internal'
    ])
    expect(assessEnvironment({ ...local, database: 'shop_production' }).reasons).toEqual([
      'the database is shop_production'
    ])
    // a word that only starts with prod is not production
    expect(assessEnvironment({ ...local, database: 'products' }).production).toBe(false)
    expect(assessEnvironment({ ...local, host: 'production.example.com' }).production).toBe(true)
  })

  it('gates on an SSH target marked production and on the project switch', () => {
    expect(assessEnvironment({ ...local, sshEnvironment: 'production' }).reasons).toEqual([
      'the SSH target is production'
    ])
    expect(assessEnvironment({ ...local, sshEnvironment: 'staging' }).production).toBe(false)
    expect(assessEnvironment({ ...local, treatAsProduction: true }).reasons).toEqual([
      'the project is marked production'
    ])
  })

  it('gates when the environment could not be read, and lists every reason', () => {
    const unknown = assessEnvironment({ appEnv: null, host: null, database: null })
    expect(unknown).toEqual({
      name: 'unknown',
      production: true,
      reasons: ['the environment could not be read']
    })
    const all = assessEnvironment({
      appEnv: 'production',
      host: 'prod-db',
      database: 'shop',
      sshEnvironment: 'production'
    })
    expect(all.name).toBe('production')
    expect(all.reasons).toHaveLength(3)
  })

  it('names the environment production whenever it is gated', () => {
    expect(assessEnvironment({ ...local, treatAsProduction: true }).name).toBe('production')
    expect(assessEnvironment({ ...local, database: 'shop_prod' }).name).toBe('production')
  })
})
