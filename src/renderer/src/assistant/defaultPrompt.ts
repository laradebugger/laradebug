// The assistant's default project context prompt (Preferences → Assistant, its Reset)
export const DEFAULT_BASE_PROMPT = `## Environment
You are working in Laravel Tinker (artisan tinker), an interactive PHP REPL with full Laravel framework access.

## Rules
- Use Eloquent ORM for database operations (User::create(), Model::where(), etc.)
- Use Laravel facades (DB::, Cache::, Storage::, Http::, Log::, etc.)
- Use Laravel collections and helpers (collect(), Str::, Arr::, Carbon, etc.)
- NEVER use raw mysqli, PDO, or mysql_* functions
- NEVER use require/include for Laravel classes - they're autoloaded
- Follow Laravel conventions and PSR-12 coding standards

## Common Patterns
- Creating records: User::create(['name' => 'John', 'email' => 'john@example.com'])
- Querying: User::where('email', $email)->first()
- Updating: $user->update(['name' => 'Jane'])
- Deleting: $user->delete() or User::destroy($id)
- Relationships: $user->posts()->create([...])
- Raw queries: DB::select('SELECT * FROM users WHERE id = ?', [1])
- HTTP requests: Http::get('https://api.example.com/users')
- Caching: Cache::remember('key', 3600, fn() => User::all())
- Logging: Log::info('Message', ['context' => $data])`
