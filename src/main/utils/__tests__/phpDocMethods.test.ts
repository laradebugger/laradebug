import { describe, it, expect } from 'vitest'
import {
  parseDocMethods,
  mergeClassMethods,
  parseDocProperties,
  pickReturnType,
  mergeClassMembers
} from '../phpDocMethods'

// Lines as Laravel writes them in Illuminate/Support/Facades/Http.php and Artisan.php
const HTTP_DOC = `/**
 * @method static \\Illuminate\\Http\\Client\\Factory globalMiddleware(callable $middleware)
 * @method static \\Illuminate\\Http\\Client\\PendingRequest withToken(string $token, string $type = 'Bearer')
 * @method static \\Illuminate\\Http\\Client\\Response|\\GuzzleHttp\\Promise\\PromiseInterface get(string $url, array|string|null $query = null)
 * @method static \\Illuminate\\Http\\Client\\Response|\\GuzzleHttp\\Promise\\PromiseInterface post(string $url, array|\\JsonSerializable|\\Illuminate\\Contracts\\Support\\Arrayable $data = [])
 * @method static \\Illuminate\\Http\\Client\\PendingRequest createPendingRequest()
 *
 * @see \\Illuminate\\Http\\Client\\Factory
 */`

describe('parseDocMethods', () => {
  it('reads every @method line: name, static, return type and parameters', () => {
    const methods = parseDocMethods(HTTP_DOC)
    expect(methods.map((m) => m.name)).toEqual([
      'globalMiddleware',
      'withToken',
      'get',
      'post',
      'createPendingRequest'
    ])
    const get = methods.find((m) => m.name === 'get')!
    expect(get).toEqual({
      name: 'get',
      isStatic: true,
      visibility: 'public',
      returnType: '\\Illuminate\\Http\\Client\\Response|\\GuzzleHttp\\Promise\\PromiseInterface',
      parameters: [
        { name: 'url', type: 'string', hasDefault: false },
        { name: 'query', type: 'array|string|null', hasDefault: true }
      ]
    })
    expect(methods.find((m) => m.name === 'createPendingRequest')!.parameters).toEqual([])
  })

  it('keeps a default that holds a comma, and a parameter with no type', () => {
    const [m] = parseDocMethods(
      ' * @method static int call(string $command, array $parameters = [1, 2], $outputBuffer = null)'
    )
    expect(m.parameters).toEqual([
      { name: 'command', type: 'string', hasDefault: false },
      { name: 'parameters', type: 'array', hasDefault: true },
      { name: 'outputBuffer', type: null, hasDefault: true }
    ])
  })

  it('reads a generic return type with a space, an instance method and no return type', () => {
    const methods = parseDocMethods(`/**
 * @method array<string, mixed> attributes()
 * @method where(string $column, mixed ...$values)
 */`)
    expect(methods[0]).toMatchObject({
      name: 'attributes',
      isStatic: false,
      returnType: 'array<string, mixed>'
    })
    expect(methods[1]).toMatchObject({ name: 'where', returnType: null })
    expect(methods[1].parameters[1]).toEqual({ name: 'values', type: 'mixed', hasDefault: false })
  })

  it('an arrow in a default is not a closing generic', () => {
    const [m] = parseDocMethods(" * @method static void each(array $map = ['a' => 1], int $n = 2)")
    expect(m.parameters.map((p) => p.name)).toEqual(['map', 'n'])
  })

  it('ignores an empty docblock and lines that are not @method', () => {
    expect(parseDocMethods('')).toEqual([])
    expect(parseDocMethods('/** @see Foo */')).toEqual([])
  })
})

describe('mergeClassMethods', () => {
  const reflected = (name: string, declaringClass: string) => ({
    name,
    parameters: [],
    returnType: null,
    visibility: 'public' as const,
    isStatic: true,
    declaringClass
  })

  it("adds the docblock's methods, drops the Facade base plumbing and mocking helpers, keeps the facade's own fake", () => {
    const FACADE = 'Illuminate\\Support\\Facades\\Facade'
    const merged = mergeClassMethods(
      [
        reflected('fake', 'Illuminate\\Support\\Facades\\Http'),
        reflected('__callStatic', FACADE),
        reflected('getFacadeRoot', FACADE),
        reflected('clearResolvedInstance', FACADE),
        reflected('spy', FACADE)
      ],
      HTTP_DOC
    )
    const names = merged.map((m) => m.name)
    expect(names).toContain('get')
    expect(names).toContain('fake')
    expect(names).not.toContain('spy')
    expect(names).not.toContain('__callStatic')
    expect(names).not.toContain('getFacadeRoot')
    expect(names).not.toContain('clearResolvedInstance')
    expect(merged.find((m) => m.name === 'fake')?.declaringClass).toBe(
      'Illuminate\\Support\\Facades\\Http'
    )
  })

  it('a real method wins over a docblock line with the same name, and the list is sorted', () => {
    const merged = mergeClassMethods([reflected('get', 'X')], HTTP_DOC)
    expect(merged.filter((m) => m.name === 'get')).toHaveLength(1)
    expect(merged.find((m) => m.name === 'get')!.parameters).toEqual([])
    const names = merged.map((m) => m.name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))
  })

  it("a model's scopes become what you call: scopeActive(Builder $q) is active(), static, without $q", () => {
    const builder = {
      name: 'query',
      type: 'Illuminate\\Database\\Eloquent\\Builder',
      hasDefault: false
    }
    const merged = mergeClassMethods(
      [
        {
          ...reflected('scopeActive', 'App\\Models\\Project'),
          isStatic: false,
          parameters: [builder]
        },
        reflected('save', 'Illuminate\\Database\\Eloquent\\Model')
      ],
      '',
      [
        {
          ...reflected('scopeOwnedBy', 'App\\Models\\Project'),
          isStatic: false,
          parameters: [builder, { name: 'userId', type: 'int', hasDefault: false }]
        },
        // Laravel 12: #[Scope] on a protected method named as it is called
        {
          ...reflected('published', 'App\\Models\\Project'),
          isStatic: false,
          visibility: 'protected' as never,
          parameters: [builder]
        },
        {
          ...reflected('scopeActive', 'App\\Models\\Project'),
          isStatic: false,
          parameters: [builder]
        }
      ]
    )
    const names = merged.map((m) => m.name)
    expect(names).toEqual(['active', 'ownedBy', 'published', 'save'])
    expect(merged.find((m) => m.name === 'ownedBy')).toMatchObject({
      isStatic: true,
      visibility: 'public',
      parameters: [{ name: 'userId', type: 'int', hasDefault: false }]
    })
  })

  it('magic methods (__callStatic, __call, __get) are never offered', () => {
    const merged = mergeClassMethods(
      [
        reflected('__callStatic', 'App\\Support\\Settings'),
        reflected('__get', 'X'),
        reflected('format', 'X')
      ],
      ''
    )
    expect(merged.map((m) => m.name)).toEqual(['format'])
  })

  it("a docblock's methods carry the class or trait it came from", () => {
    const merged = mergeClassMethods(
      [],
      [
        { owner: 'App\\Support\\Settings', doc: ' * @method static void put(string $key)' },
        {
          owner: 'Illuminate\\Database\\Eloquent\\SoftDeletes',
          doc: ' * @method static Builder withTrashed()'
        }
      ]
    )
    expect(merged.map((m) => [m.name, m.declaringClass])).toEqual([
      ['put', 'App\\Support\\Settings'],
      ['withTrashed', 'Illuminate\\Database\\Eloquent\\SoftDeletes']
    ])
  })
})

describe('parseDocProperties', () => {
  it('reads @property and @property-read with their types; @property-write is not offered', () => {
    expect(
      parseDocProperties(`/**
 * @property int $year
 * @property-read string $dayName the day
 * @property-write int $timestamp
 * @property \\Carbon\\Carbon|null $sent_at
 * @property $untyped
 */`)
    ).toEqual([
      { name: 'year', type: 'int', readOnly: false },
      { name: 'dayName', type: 'string', readOnly: true },
      { name: 'sent_at', type: '\\Carbon\\Carbon|null', readOnly: false },
      { name: 'untyped', type: null, readOnly: false }
    ])
  })
})

describe('pickReturnType', () => {
  it('the docblock when it says more than the native type', () => {
    expect(pickReturnType('static', '$this')).toBe('$this')
    expect(
      pickReturnType(
        'Illuminate\\Support\\Collection',
        '\\Illuminate\\Database\\Eloquent\\Collection<int, TModel>'
      )
    ).toBe('\\Illuminate\\Database\\Eloquent\\Collection<int, TModel>')
    expect(pickReturnType(null, 'TValue|null')).toBe('TValue|null')
  })

  it('the native type when the docblock is conditional or missing', () => {
    expect(pickReturnType('Carbon\\CarbonInterface', '($tz is null ? \\Carbon : mixed)')).toBe(
      'Carbon\\CarbonInterface'
    )
    expect(pickReturnType('array', null)).toBe('array')
    expect(pickReturnType(null, null)).toBeNull()
  })
})

describe('pickReturnType with a description after the type', () => {
  it('reads only the type, generics and all', () => {
    expect(pickReturnType(null, '$this Add days to the instance')).toBe('$this')
    expect(pickReturnType(null, '\\Illuminate\\Support\\Collection<int, TValue> the items')).toBe(
      '\\Illuminate\\Support\\Collection<int, TValue>'
    )
  })
})

describe('mergeClassMembers', () => {
  it('return types from @return, properties from the docblocks after the real ones, constants as given', () => {
    const merged = mergeClassMembers({
      methods: [
        {
          name: 'where',
          parameters: [],
          returnType: 'static',
          docReturn: '$this',
          visibility: 'public',
          isStatic: false,
          declaringClass: 'B'
        }
      ],
      scopes: [],
      docs: [
        {
          owner: 'Carbon\\Carbon',
          doc: ' * @property int $year\n * @method $this addDays(int $value = 1)'
        }
      ],
      properties: [{ name: 'year', type: 'int', readOnly: false, isStatic: false }],
      constants: [{ name: 'Draft', kind: 'case', value: 'draft' }]
    })
    expect(merged.methods.find((m) => m.name === 'where')).toMatchObject({ returnType: '$this' })
    expect(merged.methods.find((m) => m.name === 'where')).not.toHaveProperty('docReturn')
    expect(merged.methods.find((m) => m.name === 'addDays')).toMatchObject({
      returnType: '$this',
      declaringClass: 'Carbon\\Carbon'
    })
    expect(merged.properties).toEqual([
      { name: 'year', type: 'int', readOnly: false, isStatic: false }
    ])
    expect(merged.constants).toEqual([{ name: 'Draft', kind: 'case', value: 'draft' }])
    expect(merged.ancestors).toEqual([])
  })
})

describe('mergeClassMembers: names from the declaring file', () => {
  it("rewrites short names in @return, @method and @property types with the file's resolved names", () => {
    const merged = mergeClassMembers({
      methods: [
        {
          name: 'invoices',
          parameters: [],
          returnType: null,
          docReturn: 'Collection<int, Invoice>',
          names: {
            Collection: '\\Illuminate\\Database\\Eloquent\\Collection',
            Invoice: '\\App\\Models\\Invoice'
          },
          visibility: 'public',
          isStatic: false,
          declaringClass: 'App\\Support\\Report'
        }
      ],
      scopes: [],
      docs: [
        {
          owner: 'App\\Support\\Report',
          doc: ' * @method static Report make(Invoice $invoice)\n * @property Invoice $latest',
          names: { Report: '\\App\\Support\\Report', Invoice: '\\App\\Models\\Invoice' }
        }
      ],
      properties: [],
      constants: []
    })
    expect(merged.methods.find((m) => m.name === 'invoices')?.returnType).toBe(
      '\\Illuminate\\Database\\Eloquent\\Collection<int, \\App\\Models\\Invoice>'
    )
    const make = merged.methods.find((m) => m.name === 'make')!
    expect(make.returnType).toBe('\\App\\Support\\Report')
    expect(make.parameters[0].type).toBe('\\App\\Models\\Invoice')
    expect(merged.properties.find((p) => p.name === 'latest')?.type).toBe('\\App\\Models\\Invoice')
  })
})
