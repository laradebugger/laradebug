import { describe, it, expect } from 'vitest'
import { resolveAccess, type PhpType } from './typeResolver'
import { oracle, EB, QB, EC, SC, HAS_MANY, CARBON } from './testProject'

const typeAt = async (text: string): Promise<PhpType | null> =>
  (await resolveAccess(text, oracle))?.type ?? null
const model = (name: string): PhpType => ({ kind: 'model', name: `App\\Models\\${name}` })
const builder = (name: string, c = EB): PhpType => ({
  kind: 'builder',
  model: `App\\Models\\${name}`,
  cls: c
})
const collectionOf = (item: PhpType | null, c = EC): PhpType => ({
  kind: 'collection',
  cls: c,
  item
})
const klass = (name: string): PhpType => ({ kind: 'class', name })

describe('resolveAccess: helpers', () => {
  it('now(), today(), collect(), str(), request(), app(), config()', async () => {
    expect(await typeAt('now()->')).toEqual(klass(CARBON))
    expect(await typeAt('today()?->')).toEqual(klass(CARBON))
    expect(await typeAt('collect([1, 2])->')).toEqual(collectionOf(null, SC))
    expect(await typeAt("str('x')->")).toEqual(klass('Illuminate\\Support\\Stringable'))
    expect(await typeAt('request()->')).toEqual(klass('Illuminate\\Http\\Request'))
    expect(await typeAt('app()->')).toEqual(klass('Illuminate\\Foundation\\Application'))
    expect(await typeAt('config()->')).toEqual(klass('Illuminate\\Config\\Repository'))
  })

  it('app(X::class) and resolve(X::class) are X; a model class is a model', async () => {
    expect(await typeAt('resolve(StripeGateway::class)->')).toEqual(
      klass('App\\Services\\Payments\\StripeGateway')
    )
    expect(await typeAt('app(\\App\\Models\\Invoice::class)->')).toEqual(model('Invoice'))
    expect(await typeAt('app()->make(StripeGateway::class)->')).toEqual(
      klass('App\\Services\\Payments\\StripeGateway')
    )
  })

  it('the signed-in user: auth()->user(), request()->user()', async () => {
    expect(await typeAt('auth()->user()->')).toEqual(model('User'))
    expect(await typeAt('request()->user()->')).toEqual(model('User'))
  })

  it('Carbon keeps its type through $this, and stops at a string', async () => {
    expect(await typeAt('now()->addDays(3)->copy()->')).toEqual(klass(CARBON))
    expect(await typeAt("now()->format('Y')->")).toBeNull()
  })
})

describe('resolveAccess: Eloquent', () => {
  it('a model class before ::, statics that are builders, models, collections or nothing', async () => {
    expect(await typeAt('Invoice::')).toEqual({ kind: 'static', name: 'App\\Models\\Invoice' })
    expect(await typeAt('Invoice::query()->')).toEqual(builder('Invoice'))
    expect(await typeAt("Invoice::where('a', 1)->with('lines')->latest()->")).toEqual(
      builder('Invoice')
    )
    expect(await typeAt('Invoice::first()->')).toEqual(model('Invoice'))
    expect(await typeAt('Invoice::find(1)->')).toEqual(model('Invoice'))
    expect(await typeAt('Invoice::firstOrCreate([])->')).toEqual(model('Invoice'))
    expect(await typeAt('Invoice::all()->')).toEqual(collectionOf(model('Invoice')))
    expect(await typeAt("Invoice::where('a', 1)->get()->")).toEqual(collectionOf(model('Invoice')))
    expect(await typeAt('Invoice::count()->')).toBeNull()
    expect(await typeAt("Invoice::pluck('id')->")).toEqual(collectionOf(null, SC))
    expect(await typeAt('Invoice::paginate()->')).toEqual(
      collectionOf(model('Invoice'), 'Illuminate\\Pagination\\LengthAwarePaginator')
    )
  })

  it("a model's scopes are builders, statically and on a builder", async () => {
    expect(await typeAt('Invoice::active()->')).toEqual(builder('Invoice'))
    expect(await typeAt("Invoice::where('a', 1)->active()->first()->")).toEqual(model('Invoice'))
  })

  it("the builder's own return types: toBase() is the query builder", async () => {
    expect(await typeAt('Invoice::query()->toBase()->')).toEqual({
      kind: 'builder',
      model: null,
      cls: QB
    })
  })

  it('relations and attributes of an instance', async () => {
    const pre = '$invoice = Invoice::first();\n'
    expect(await typeAt(pre + '$invoice->customer->')).toEqual(model('User'))
    expect(await typeAt(pre + '$invoice->lines->')).toEqual(collectionOf(model('Deployment')))
    expect(await typeAt(pre + '$invoice->lines->first()->')).toEqual(model('Deployment'))
    expect(await typeAt(pre + '$invoice->lines()->')).toEqual(builder('Deployment', HAS_MANY))
    expect(await typeAt(pre + "$invoice->lines()->where('a', 1)->first()->")).toEqual(
      model('Deployment')
    )
    expect(await typeAt(pre + '$invoice->lines()->create([])->')).toEqual(model('Deployment'))
    expect(await typeAt(pre + '$invoice->paid_at->')).toEqual(klass(CARBON))
    expect(await typeAt(pre + '$invoice->created_at->')).toEqual(klass(CARBON))
    expect(await typeAt(pre + '$invoice->status->')).toEqual(klass('App\\Enums\\InvoiceStatus'))
    expect(await typeAt(pre + '$invoice->fresh()->')).toEqual(model('Invoice'))
    expect(await typeAt(pre + '$invoice->total_label->')).toBeNull()
    expect(await typeAt(pre + '$invoice->meta->')).toBeNull()
    expect(await typeAt(pre + '$invoice->latestLine->')).toBeNull()
  })
})

describe('resolveAccess: collections', () => {
  it('items through first(), an index, and methods that keep the collection; map() forgets the item', async () => {
    const pre = '$users = User::all();\n'
    expect(await typeAt(pre + '$users->')).toEqual(collectionOf(model('User')))
    expect(await typeAt(pre + '$users->first()->')).toEqual(model('User'))
    expect(await typeAt(pre + '$users[0]->')).toEqual(model('User'))
    expect(await typeAt(pre + '$users->filter(fn ($u) => $u->active)->last()->')).toEqual(
      model('User')
    )
    expect(await typeAt(pre + '$users->map(fn ($u) => $u->id)->first()->')).toBeNull()
    expect(await typeAt('collect([1])->first()->')).toBeNull()
  })
})

describe('resolveAccess: variables', () => {
  it('foreach, both forms, over a collection or a relation', async () => {
    expect(await typeAt('foreach (User::all() as $user) {\n  $user->')).toEqual(model('User'))
    expect(
      await typeAt(
        '$invoice = Invoice::find(1);\nforeach ($invoice->lines as $i => $line) {\n  $line->'
      )
    ).toEqual(model('Deployment'))
  })

  it('typed closure and catch parameters, and an @var docblock', async () => {
    expect(await typeAt('$f = fn (Invoice $i) => $i->')).toEqual(model('Invoice'))
    expect(await typeAt('function (?\\App\\Models\\User $u) { return $u->')).toEqual(model('User'))
    expect(await typeAt('try {} catch (\\Illuminate\\Database\\QueryException $e) { $e->')).toEqual(
      klass('Illuminate\\Database\\QueryException')
    )
    expect(await typeAt('/** @var \\App\\Models\\Invoice $x */\n$x->')).toEqual(model('Invoice'))
  })

  it('the last assignment counts; a reassignment that uses itself resolves; a loop ends', async () => {
    expect(await typeAt('$x = now();\n$x = Invoice::first();\n$x->')).toEqual(model('Invoice'))
    expect(await typeAt("$q = Invoice::query();\n$q = $q->where('a', 1);\n$q->")).toEqual(
      builder('Invoice')
    )
    expect(await typeAt('$a = $a->next();\n$a->')).toBeNull()
    expect(await typeAt('$nope->')).toBeNull()
  })

  it('a keyword before a variable is not its type: clone, throw, yield, print', async () => {
    expect(await typeAt('$u = User::first();\n$c = clone $u;\nreturn $u->')).toEqual(model('User'))
    expect(await typeAt('$u = User::first();\nprint $u;\n$u->')).toEqual(model('User'))
  })

  it("the base variable is the chain's own, not a same-named closure parameter inside it", async () => {
    expect(await typeAt('$u = User::all();\n$u->map(fn (Invoice $u) => $u)->')).toEqual(
      collectionOf(null, SC)
    )
    expect(
      await typeAt('$u = User::all();\n$u->filter(fn (Invoice $u) => true)->first()->')
    ).toEqual(model('User'))
  })

  it('use lines: an alias, a group use', async () => {
    expect(await typeAt('use App\\Models\\Invoice as Bill;\nBill::first()->')).toEqual(
      model('Invoice')
    )
    expect(await typeAt('use App\\Models\\{User, Invoice as Inv};\nInv::first()->')).toEqual(
      model('Invoice')
    )
  })
})

describe('resolveAccess: facades, enums, plain classes', () => {
  it("a facade's @method return types; without them, the accessor's methods", async () => {
    expect(await typeAt("Http::withToken('x')->")).toEqual(
      klass('Illuminate\\Http\\Client\\PendingRequest')
    )
    expect(await typeAt("Http::withToken('x')->get('https://x')->")).toEqual(
      klass('Illuminate\\Http\\Client\\Response')
    )
    expect(await typeAt("DB::table('users')->where('a', 1)->")).toEqual({
      kind: 'builder',
      model: null,
      cls: QB
    })
    expect(await typeAt("DB::table('users')->get()->first()->")).toEqual(klass('stdClass'))
    expect(await typeAt('Payments::client()->')).toEqual(
      klass('App\\Services\\Payments\\StripeGateway')
    )
    expect(await typeAt('Payments::charge(5)->')).toBeNull()
  })

  it("an enum's cases and static constructors are the enum", async () => {
    expect(await typeAt('InvoiceStatus::Draft->')).toEqual(klass('App\\Enums\\InvoiceStatus'))
    expect(await typeAt("InvoiceStatus::from('draft')->")).toEqual(
      klass('App\\Enums\\InvoiceStatus')
    )
    expect(await typeAt('InvoiceStatus::DEFAULT->')).toBeNull()
  })

  it("a static factory method on a plain class: Str::of('x')->upper()", async () => {
    expect(await typeAt("Str::of('x')->upper()->")).toEqual(
      klass('Illuminate\\Support\\Stringable')
    )
  })

  it('unknown is null, never a guess', async () => {
    expect(await typeAt('foo()->')).toBeNull()
    expect(await typeAt('($a ?? $b)->')).toBeNull()
    expect(await typeAt('static::')).toBeNull()
    expect(await typeAt('Nope::first()->')).toBeNull()
    // a long chain stops at the step limit without throwing
    expect(await typeAt('now()' + '->copy()'.repeat(40) + '->')).toBeNull()
  })
})

describe('resolveAccess: factories', () => {
  it('a model factory: create() and make() are the model, after count() a collection', async () => {
    expect(await typeAt('User::factory()->')).toEqual({
      kind: 'factory',
      model: 'App\\Models\\User',
      cls: 'Database\\Factories\\UserFactory',
      many: false
    })
    expect(await typeAt('User::factory()->unverified()->create()->')).toEqual(model('User'))
    expect(await typeAt('User::factory()->make()->')).toEqual(model('User'))
    expect(await typeAt('User::factory()->count(3)->create()->')).toEqual(
      collectionOf(model('User'))
    )
    expect(await typeAt('User::factory(3)->create()->')).toEqual(collectionOf(model('User')))
    expect(await typeAt('User::factory()->createMany([])->')).toEqual(collectionOf(model('User')))
  })
})

describe('resolveAccess: closure parameters without a type', () => {
  it("a collection's callbacks get the item", async () => {
    const pre = '$users = User::all();\n'
    expect(await typeAt(pre + '$users->each(fn ($u) => $u->')).toEqual(model('User'))
    expect(await typeAt(pre + '$users->map(function ($user) {\n  return $user->')).toEqual(
      model('User')
    )
    expect(await typeAt(pre + '$users->filter(fn ($u, $key) => $u->')).toEqual(model('User'))
    expect(await typeAt(pre + '$users->reduce(fn ($carry, $u) => $u->')).toEqual(model('User'))
    expect(await typeAt(pre + '$users->each(fn ($u, $key) => $key->')).toBeNull()
  })

  it("a builder's where() and when() get the same builder; whereHas() the relation's", async () => {
    expect(await typeAt('Invoice::where(fn ($q) => $q->')).toEqual(builder('Invoice'))
    expect(await typeAt('Invoice::query()->when(true, function ($query) {\n  $query->')).toEqual(
      builder('Invoice')
    )
    expect(await typeAt("Invoice::whereHas('lines', fn ($q) => $q->")).toEqual(
      builder('Deployment', HAS_MANY)
    )
    expect(await typeAt("Invoice::with(['lines' => fn ($q) => $q->")).toEqual(
      builder('Deployment', HAS_MANY)
    )
  })

  it("a builder's chunk() gets a collection, each() the model", async () => {
    expect(
      await typeAt('Invoice::query()->chunk(100, function ($invoices) {\n  $invoices->')
    ).toEqual(collectionOf(model('Invoice')))
    expect(await typeAt('Invoice::query()->each(fn ($invoice) => $invoice->')).toEqual(
      model('Invoice')
    )
  })

  it('a closure parameter shadows an outer variable of the same name only inside the closure', async () => {
    expect(await typeAt('$u = now();\nUser::all()->each(fn ($u) => $u->')).toEqual(model('User'))
    expect(await typeAt('$u = now();\nUser::all()->each(fn ($u) => 1);\n$u->')).toEqual(
      klass(CARBON)
    )
  })
})

describe('resolveAccess: instanceof', () => {
  it('narrows a variable inside the if', async () => {
    expect(await typeAt('$x = request()->input();\nif ($x instanceof Invoice) {\n  $x->')).toEqual(
      model('Invoice')
    )
  })
})

describe('resolveAccess: more shapes', () => {
  it('a typed @property attribute (\\Carbon\\Carbon|null) is that class', async () => {
    expect(await typeAt('$invoice = Invoice::first();\n$invoice->sent_at->')).toEqual(
      klass('Carbon\\Carbon')
    )
  })

  it("a closure passed to tap(), with() or optional() gets the first argument's type", async () => {
    expect(await typeAt('tap(Invoice::first(), fn ($i) => $i->')).toEqual(model('Invoice'))
    expect(await typeAt('with(now(), function ($d) {\n  return $d->')).toEqual(klass(CARBON))
  })

  it("an enum's cases() is a list of the enum: foreach over it gives a case", async () => {
    expect(await typeAt('foreach (InvoiceStatus::cases() as $case) {\n  $case->')).toEqual(
      klass('App\\Enums\\InvoiceStatus')
    )
    expect(await typeAt('InvoiceStatus::cases()->')).toBeNull()
  })

  it('PHP 8.4: new X()->method() without parentheses around new', async () => {
    expect(await typeAt('new \\App\\Models\\Invoice()->fresh()->')).toEqual(model('Invoice'))
  })
})

describe('resolveAccess: scope', () => {
  it('a closure parameter or a variable set inside a closure is gone once the closure has closed', async () => {
    expect(await typeAt('$u = Invoice::first();\n$x->each(fn (User $u) => 1);\n$u->')).toEqual(
      model('Invoice')
    )
    expect(
      await typeAt(
        '$u = Invoice::first();\n$xs->each(function ($o) { $u = User::first(); });\n$u->'
      )
    ).toEqual(model('Invoice'))
    // inside the closure it is there
    expect(
      await typeAt(
        '$u = Invoice::first();\n$xs->each(function ($o) {\n  $u = User::first();\n  $u->'
      )
    ).toEqual(model('User'))
    // an if block is not a scope in PHP: a variable set in it is still there after it
    expect(await typeAt('if (true) {\n  $u = User::first();\n}\n$u->')).toEqual(model('User'))
  })

  it('instanceof narrows only inside the if body, and never when negated', async () => {
    expect(await typeAt('$x = User::first();\nif ($x instanceof Invoice) {}\n$x->')).toEqual(
      model('User')
    )
    expect(await typeAt('$x = User::first();\nif (! $x instanceof Invoice) {\n  $x->')).toEqual(
      model('User')
    )
    expect(await typeAt('$x = User::first();\nif (!($x instanceof Invoice)) {\n  $x->')).toEqual(
      model('User')
    )
    expect(
      await typeAt('$x = User::first();\nif ($x instanceof Invoice && true) {\n  $x->')
    ).toEqual(model('Invoice'))
  })
})

describe('resolveAccess: review fixes', () => {
  it('a keyword before a variable in parentheses is not a type: (clone $u), (print $u)', async () => {
    expect(await typeAt('$u = User::first();\n$c = (clone $u);\n$u->')).toEqual(model('User'))
  })

  it('a typed parameter with a default keeps its type', async () => {
    expect(await typeAt('$f = function (?Invoice $inv = null) {\n  $inv->')).toEqual(
      model('Invoice')
    )
  })

  it('a parenthesised expression and tap() look their variables up where they are, not at the cursor', async () => {
    expect(await typeAt('$a = User::first();\n$b = ($a);\n$a = Invoice::first();\n$b->')).toEqual(
      model('User')
    )
    expect(
      await typeAt('$u = User::first();\n$t = tap($u);\n$u = Invoice::first();\n$t->')
    ).toEqual(model('User'))
  })

  it('a scope from a trait the model uses is a scope', async () => {
    expect(await typeAt('Invoice::query()->published()->')).toEqual(builder('Invoice'))
  })
})
