import { describe, it, expect, vi } from 'vitest'
import {
  buildTinkerCommand,
  buildSshTinkerCommand,
  buildKillCommand,
  killPattern
} from '../tinkerCommand'
import type { SshSettings } from '../../../shared/types'

vi.mock('../phpResolver', () => ({ resolvePhpPath: () => '/usr/bin/php' }))
vi.mock('../safeEnvironment', () => ({ getSafeEnvironment: () => ({ PATH: '/usr/bin' }) }))

const ssh: SshSettings = {
  host: 'staging.example.com',
  port: 22,
  user: 'deploy',
  authMethod: 'agent',
  remotePath: '/var/www/app',
  environment: 'staging'
}

describe('run id marker', () => {
  it('is passed to local php', () => {
    const cmd = buildTinkerCommand('/p', 'code', undefined, undefined, 'run-1')
    expect(cmd.args.slice(0, 2)).toEqual(['-d', 'laradebug.run=run-1'])
  })

  it('is passed through sail php', () => {
    const cmd = buildTinkerCommand('/p', 'code', { executionMode: 'sail' }, undefined, 'run-1')
    expect(cmd.command).toBe('./vendor/bin/sail')
    expect(cmd.args.slice(0, 3)).toEqual(['php', '-d', 'laradebug.run=run-1'])
  })

  it('is passed inside docker compose exec', () => {
    const cmd = buildTinkerCommand(
      '/p',
      'code',
      { executionMode: 'docker-compose', composeService: 'app' },
      undefined,
      'run-1'
    )
    expect(cmd.args.join(' ')).toContain('app php -d laradebug.run=run-1 artisan tinker')
  })

  it('is passed inside docker exec, which gets no -T', () => {
    const cmd = buildTinkerCommand(
      '/p',
      'code',
      { executionMode: 'docker', containerName: 'app-1' },
      undefined,
      'run-1'
    )
    expect(cmd.args).not.toContain('-T')
    expect(cmd.args.join(' ')).toContain('app-1 php -d laradebug.run=run-1 artisan tinker')
  })

  it('is passed over ssh', () => {
    const cmd = buildSshTinkerCommand('code', ssh, undefined, { runId: 'run-1' })
    expect(cmd.args[cmd.args.length - 1]).toContain('php -d laradebug.run=run-1 artisan tinker')
  })

  it('is omitted when no run id is given', () => {
    const cmd = buildTinkerCommand('/p', 'code')
    expect(cmd.args).toEqual(['artisan', 'tinker', '--execute=code'])
  })
})

describe('buildKillCommand', () => {
  it('matches the marker without matching itself', () => {
    expect(killPattern('run-1')).toBe('laradebug.ru[n]=run-1')
  })

  it('is null for local runs', () => {
    expect(buildKillCommand('run-1', '/p')).toBeNull()
    expect(buildKillCommand('run-1', '/p', { executionMode: 'local' })).toBeNull()
  })

  it('uses docker compose for sail', () => {
    const cmd = buildKillCommand('run-1', '/p', { executionMode: 'sail' })!
    expect(cmd.command).toBe('docker')
    expect(cmd.args).toEqual([
      'compose',
      'exec',
      '-T',
      'laravel.test',
      'pkill',
      '-f',
      'laradebug.ru[n]=run-1'
    ])
    expect(cmd.options.cwd).toBe('/p')
  })

  it('uses the compose file and service for docker-compose', () => {
    const cmd = buildKillCommand('run-1', '/p', {
      executionMode: 'docker-compose',
      composePath: 'docker/compose.yml',
      composeService: 'php'
    })!
    expect(cmd.args).toEqual([
      'compose',
      '-f',
      'docker/compose.yml',
      'exec',
      '-T',
      'php',
      'pkill',
      '-f',
      'laradebug.ru[n]=run-1'
    ])
  })

  it('uses docker exec for a container', () => {
    const cmd = buildKillCommand('run-1', '/p', {
      executionMode: 'docker',
      containerName: 'app-1'
    })!
    expect(cmd.args).toEqual(['exec', 'app-1', 'pkill', '-f', 'laradebug.ru[n]=run-1'])
  })

  it('uses ssh for a remote', () => {
    const cmd = buildKillCommand('run-1', '/p', undefined, ssh)!
    expect(cmd.command).toBe('ssh')
    expect(cmd.args[cmd.args.length - 1]).toBe('pkill -f "laradebug.ru[n]=run-1"')
  })
})
