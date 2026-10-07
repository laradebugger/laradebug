import { describe, it, expect } from 'vitest'
import { lexicalContext } from './lexicalContext'

describe('lexicalContext', () => {
  it('plain code', () => {
    expect(lexicalContext('$user = User::first();\n$user->')).toEqual({ kind: 'code' })
  })

  it('a // or # line comment, and a /* */ block comment; a #[ attribute is code', () => {
    expect(lexicalContext('// find the user and ')).toEqual({ kind: 'comment' })
    expect(lexicalContext('# note ')).toEqual({ kind: 'comment' })
    expect(lexicalContext('/* a\nlong note ')).toEqual({ kind: 'comment' })
    expect(lexicalContext('/* done */ $x->')).toEqual({ kind: 'code' })
    expect(lexicalContext('// line one\n$x->')).toEqual({ kind: 'code' })
    expect(lexicalContext('#[Scope]\nfunction ')).toEqual({ kind: 'code' })
  })

  it('a string, with escaped quotes and a comment marker inside it', () => {
    expect(lexicalContext("echo 'it\\'s a // not a comment ")).toEqual({
      kind: 'string',
      key: null,
      prefix: "it\\'s a // not a comment "
    })
    expect(lexicalContext('echo "say \\"hi\\" ')).toMatchObject({ kind: 'string', key: null })
    expect(lexicalContext("echo 'done'; $x->")).toEqual({ kind: 'code' })
  })

  it('the first argument of a key helper is a key, with what is typed so far', () => {
    expect(lexicalContext("config('app.")).toEqual({
      kind: 'string',
      key: 'config',
      prefix: 'app.'
    })
    expect(lexicalContext('Config::get("database.')).toEqual({
      kind: 'string',
      key: 'config',
      prefix: 'database.'
    })
    expect(lexicalContext("config()->get('mail")).toEqual({
      kind: 'string',
      key: 'config',
      prefix: 'mail'
    })
    expect(lexicalContext("route( 'dash")).toEqual({ kind: 'string', key: 'route', prefix: 'dash' })
    expect(lexicalContext("redirect()->route('")).toEqual({
      kind: 'string',
      key: 'route',
      prefix: ''
    })
    expect(lexicalContext("to_route('home")).toEqual({
      kind: 'string',
      key: 'route',
      prefix: 'home'
    })
    expect(lexicalContext("env('APP_")).toEqual({ kind: 'string', key: 'env', prefix: 'APP_' })
    expect(lexicalContext("DB::table('us")).toEqual({ kind: 'string', key: 'table', prefix: 'us' })
    expect(lexicalContext("Schema::hasTable('")).toEqual({
      kind: 'string',
      key: 'table',
      prefix: ''
    })
  })

  it('a second argument, or a look-alike function, is not a key', () => {
    expect(lexicalContext("config('app.name', 'fall")).toEqual({
      kind: 'string',
      key: null,
      prefix: 'fall'
    })
    expect(lexicalContext("myconfig('x")).toEqual({ kind: 'string', key: null, prefix: 'x' })
    expect(lexicalContext("$this->config('x")).toEqual({ kind: 'string', key: null, prefix: 'x' })
  })

  it('a heredoc is a string until its closing marker', () => {
    expect(lexicalContext('$sql = <<<SQL\nselect * from ')).toMatchObject({
      kind: 'string',
      key: null
    })
    expect(lexicalContext("$sql = <<<'SQL'\nselect\nSQL;\n$x->")).toEqual({ kind: 'code' })
  })

  it('interpolation inside a double-quoted string is code, from where it starts', () => {
    expect(lexicalContext('echo "Hi {$user->')).toEqual({ kind: 'code', from: 10 })
    expect(lexicalContext('echo "Hi $user->')).toEqual({ kind: 'code', from: 9 })
    expect(lexicalContext('echo "Hi {$user->name} and ')).toMatchObject({
      kind: 'string',
      key: null
    })
    expect(lexicalContext("echo 'Hi {$user->")).toMatchObject({ kind: 'string' })
  })
})
