import * as fs from 'fs/promises'
import * as path from 'path'
import { buildRunnerSource } from '../utils/runnerSource'
import { phpRunner } from './PhpRunner'
import { assessEnvironment, type EnvironmentAssessment } from '../../shared/environment'
import { logger } from './LoggerService'
import { projectService } from './ProjectService'
import { settingsService } from './SettingsService'
import { statementKind, writeVerb, tablesIn, singleDdl } from '../../shared/sql'
import type {
  DbToolContext,
  TableDescription,
  ModelQueryResult,
  TableInfo,
  ColumnInfo,
  ConnectionInfo,
  QueryOptions,
  DbQueryResult,
  ActivityBatchRequest,
  ActivityBatchResult,
  ExportRequest,
  SshSettings,
  DatabaseCommitPayload,
  DatabaseCommitResult,
  ForeignKeyInfo,
  AvailableConnectionsResult,
  FkLabelRequest
} from '../../shared/types'

/**
 * Pull the human-readable cause out of a Laravel QueryException message,
 * which usually looks like:
 *   SQLSTATE[HY000] [2002] php_network_getaddresses: getaddrinfo for mysql failed... (Connection: mysql, SQL: SHOW TABLES)
 * Strip the SQL suffix and the SQLSTATE prefix so the panel banner is readable.
 */
function extractDbErrorMessage(raw: string): string {
  const withoutSql = raw.replace(/\s*\(Connection:[^)]*,\s*SQL:[^)]*\)\s*$/, '')
  const sqlState = withoutSql.match(/SQLSTATE\[[^\]]+\](?:\s*\[\d+\])?\s*(.*)/)
  return (sqlState ? sqlState[1] : withoutSql).trim() || raw
}

const FILTER_OPERATORS = new Set<string>([
  '=',
  '!=',
  'like',
  '>',
  '<',
  '>=',
  '<=',
  'is null',
  'is not null',
  'in' // comma-separated values, applied with whereIn
])

/**
 * A row can only be updated or deleted when every primary key column has a
 * value. Without one the WHERE clause would be empty and hit the whole table.
 */
function assertPrimaryKey(primaryKey: Record<string, unknown> | undefined, action: string): void {
  const values = Object.values(primaryKey ?? {})
  if (values.length === 0 || values.some((value) => value === undefined || value === null)) {
    throw new Error(`Cannot ${action} a row without a complete primary key`)
  }
}

/** The ids the drawer makes for its own runs — nothing else reaches the runner or a kill */
export const DRAWER_RUN_ID = /^db-[A-Za-z0-9-]{1,80}$/

export class DatabaseService {
  private readonly DEFAULT_TIMEOUT_MS = 30000
  /** The label column found for a referenced table, per connection, so later pages skip the search */
  private labelColumns = new Map<string, string | null>()
  // The tables list for the model's describe tool: fetched at most once a minute per connection
  private tablesCache = new Map<string, { at: number; tables: TableInfo[] }>()
  private environmentCache = new Map<
    string,
    { at: number; facts: { appEnv: string | null; host: string | null; database: string | null } }
  >()
  private readonly MAX_ROWS_PER_PAGE = 1000
  /** Export CSV stops here; the notice says so */
  readonly EXPORT_MAX_ROWS = 10000

  /**
   * Run a closure body (ending in `return …`) through the runner and return what it returned.
   * The runner emits the value as a `result` record, so anything else the project prints is ignored.
   */
  private async executePHP(
    projectPath: string,
    code: string,
    sshSettings?: SshSettings,
    runId?: string
  ): Promise<unknown> {
    const source = buildRunnerSource(code, {
      mode: 'result',
      captureSql: false,
      captureHttp: false
    })
    const project = sshSettings ? null : projectService.getProjectByPath(projectPath)
    const timeoutMs = settingsService.get('defaultTimeout') ?? this.DEFAULT_TIMEOUT_MS

    const outcome = await phpRunner.run({
      runId: runId ?? `db-${crypto.randomUUID()}`,
      pool: 'database',
      projectPath,
      source,
      dockerSettings: project?.docker,
      sshSettings,
      timeoutMs
    })

    if (outcome.end === 'timeout') {
      throw new Error(`Execution timeout (${timeoutMs / 1000}s)`)
    }
    if (outcome.end === 'spawnError' || outcome.end === 'refused') {
      throw new Error(outcome.error ?? 'Could not start PHP')
    }

    for (const item of outcome.items) {
      if (item.kind !== 'record') continue
      if (item.record.type === 'result') return item.record.data
      if (item.record.type === 'exception') {
        throw new Error(extractDbErrorMessage(item.record.message))
      }
    }

    if (outcome.exitCode !== 0) {
      logger.error('Database PHP execution failed:', outcome.stderr)
      throw new Error(outcome.stderr || `Process exited with code ${outcome.exitCode}`)
    }
    const printed = outcome.items
      .filter((item) => item.kind === 'text')
      .map((item) => (item as { text: string }).text)
      .join('')
    logger.error('Database PHP produced no result:', printed)
    throw new Error('The database query produced no result')
  }

  /**
   * Generate PHP code to set up the $db variable for the correct connection
   */
  private getDbSetupCode(connectionName?: string, databaseOverride?: string): string {
    if (!connectionName) return '$db = DB::getFacadeRoot();'
    const safeName = connectionName.replace(/[^a-zA-Z0-9_]/g, '')
    if (databaseOverride) {
      // The names travel as base64 JSON: values never go into the PHP source
      const target = Buffer.from(
        JSON.stringify({ connection: connectionName, database: databaseOverride })
      ).toString('base64')
      return `
        $__target = json_decode(base64_decode('${target}'), true);
        config(['database.connections._temp_browse' => array_merge(
          config('database.connections.' . preg_replace('/[^a-zA-Z0-9_]/', '', $__target['connection'])),
          ['database' => $__target['database']]
        )]);
        DB::purge('_temp_browse');
        $db = DB::connection('_temp_browse');
      `
    }
    return `$db = DB::connection('${safeName}');`
  }

  /**
   * Get all available database connections (Laravel-configured + discovered on same servers)
   */
  async getAvailableConnections(
    projectPath: string,
    sshSettings?: SshSettings
  ): Promise<AvailableConnectionsResult> {
    const phpCode = `
      $laravelConnections = config('database.connections');
      $default = config('database.default');
      $result = [];
      $discoveredServers = [];

      foreach ($laravelConnections as $name => $config) {
        $driver = $config['driver'] ?? 'unknown';
        $database = $config['database'] ?? '';

        $result[] = [
          'name' => $name,
          'driver' => $driver,
          'database' => $database,
          'connection' => $name,
          'isLaravelConnection' => true,
        ];

        $serverKey = $driver . ':' . ($config['host'] ?? '') . ':' . ($config['port'] ?? '');
        if ($driver === 'sqlite' || isset($discoveredServers[$serverKey])) continue;
        $discoveredServers[$serverKey] = true;

        try {
          $conn = DB::connection($name);
          $databases = [];
          if ($driver === 'mysql') {
            $databases = array_column($conn->select('SHOW DATABASES'), 'Database');
          } elseif ($driver === 'pgsql') {
            $databases = array_column($conn->select("SELECT datname FROM pg_database WHERE datistemplate = false"), 'datname');
          } elseif ($driver === 'sqlsrv') {
            $databases = array_column($conn->select("SELECT name FROM sys.databases WHERE database_id > 4"), 'name');
          }

          $configuredDbs = [];
          foreach ($laravelConnections as $c) {
            if (($c['driver'] ?? '') === $driver && ($c['host'] ?? '') === ($config['host'] ?? '')) {
              $configuredDbs[] = $c['database'] ?? '';
            }
          }

          $systemDbs = ['information_schema', 'performance_schema', 'mysql', 'sys', 'postgres', 'template0', 'template1', 'master', 'tempdb', 'model', 'msdb'];
          foreach ($databases as $db) {
            if (in_array($db, $configuredDbs) || in_array($db, $systemDbs)) continue;
            $result[] = [
              'name' => $name . ':' . $db,
              'driver' => $driver,
              'database' => $db,
              'connection' => $name,
              'isLaravelConnection' => false,
            ];
          }
        } catch (\\Exception $e) {
          // Silently skip discovery failures
        }
      }
      return ['default' => $default, 'connections' => $result];
    `

    const result = (await this.executePHP(
      projectPath,
      phpCode,
      sshSettings
    )) as AvailableConnectionsResult
    return result
  }

  /** What getConnectionInfo learned, per project, target and connection, for a minute */
  private connectionInfoCache = new Map<string, { info: ConnectionInfo; at: number }>()

  /**
   * The driver and database Laravel itself uses for the connection. Not the `.env` text: the
   * environment (a test, Docker's `-e`), a cached config or `config/database.php` can say
   * otherwise, and the wrong driver means the wrong SQL (`SHOW TABLES` on SQLite). The `.env`
   * text is the fallback when Laravel cannot answer.
   */
  async getConnectionInfo(
    projectPath: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<ConnectionInfo> {
    const key = JSON.stringify([
      projectPath,
      sshSettings ?? null,
      connectionName ?? null,
      databaseOverride ?? null
    ])
    const cached = this.connectionInfoCache.get(key)
    if (cached && Date.now() - cached.at < 60_000) return cached.info
    const info = await this.readConnectionInfo(
      projectPath,
      sshSettings,
      connectionName,
      databaseOverride
    )
    this.connectionInfoCache.set(key, { info, at: Date.now() })
    return info
  }

  private async readConnectionInfo(
    projectPath: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<ConnectionInfo> {
    {
      try {
        const dbSetup = this.getDbSetupCode(connectionName, databaseOverride)
        const phpCode = `
          ${dbSetup}
          $conn = $db->getConfig('driver');
          $database = $db->getDatabaseName();
          return ['driver' => $conn, 'database' => $database];
        `
        const result = (await this.executePHP(projectPath, phpCode, sshSettings)) as {
          driver: string
          database: string
        }
        if (result && typeof result.driver === 'string') {
          return {
            driver: result.driver as ConnectionInfo['driver'],
            database: result.database
          }
        }
      } catch {
        // Laravel could not answer: what .env says
      }
    }

    try {
      const envPath = path.join(projectPath, '.env')
      const envContent = await fs.readFile(envPath, 'utf-8')

      const getValue = (key: string): string | null => {
        const match = envContent.match(new RegExp(`^${key}=(.*)$`, 'm'))
        return match ? match[1].trim().replace(/^["']|["']$/g, '') : null
      }

      const driver = getValue('DB_CONNECTION') || 'mysql'
      const database = getValue('DB_DATABASE') || ''

      return {
        driver: driver as ConnectionInfo['driver'],
        database
      }
    } catch {
      return { driver: 'mysql', database: '' }
    }
  }

  /**
   * Get all tables in the database
   */
  async getTables(
    projectPath: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<TableInfo[]> {
    const connectionInfo = await this.getConnectionInfo(
      projectPath,
      sshSettings,
      connectionName,
      databaseOverride
    )
    const dbSetup = this.getDbSetupCode(connectionName, databaseOverride)

    let phpCode: string

    // Each driver answers with the name, an approximate size, the tables its foreign keys point
    // at, and which of created_at / updated_at it has — one runner call for the whole column
    switch (connectionInfo.driver) {
      case 'sqlite':
        phpCode = `
          ${dbSetup}
          $names = array_map(fn($t) => $t->name, $db->select("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"));
          $out = [];
          foreach ($names as $name) {
            $safe = preg_replace('/[^A-Za-z0-9_]/', '', $name);
            $count = null;
            try { $count = (int) $db->selectOne("SELECT count(*) AS c FROM \\"$safe\\"")->c; } catch (\\Throwable $e) {}
            $refs = [];
            try { foreach ($db->select("PRAGMA foreign_key_list(\\"$safe\\")") as $fk) { $refs[$fk->table] = true; } } catch (\\Throwable $e) {}
            $stamps = [];
            try { foreach ($db->select("PRAGMA table_info(\\"$safe\\")") as $col) { if (in_array($col->name, ['created_at', 'updated_at'], true)) $stamps[] = $col->name; } } catch (\\Throwable $e) {}
            $row = ['name' => $name, 'references' => array_keys($refs), 'timestamps' => $stamps];
            if ($count !== null) $row['rowCount'] = $count;
            $out[] = $row;
          }
          return $out;
        `
        break
      case 'pgsql':
        phpCode = `
          ${dbSetup}
          $out = [];
          foreach ($db->select("SELECT tablename AS name FROM pg_catalog.pg_tables WHERE schemaname = 'public' ORDER BY tablename") as $t) {
            $out[$t->name] = ['name' => $t->name, 'references' => [], 'timestamps' => []];
          }
          foreach ($db->select("SELECT c.relname AS name, c.reltuples::bigint AS n FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE ns.nspname = 'public' AND c.relkind = 'r'") as $r) {
            if (isset($out[$r->name]) && $r->n >= 0) $out[$r->name]['rowCount'] = (int) $r->n;
          }
          foreach ($db->select("SELECT conrelid::regclass::text AS t, confrelid::regclass::text AS r FROM pg_constraint WHERE contype = 'f'") as $fk) {
            $t = trim($fk->t, '"'); $r = trim($fk->r, '"');
            if (isset($out[$t]) && !in_array($r, $out[$t]['references'], true)) $out[$t]['references'][] = $r;
          }
          foreach ($db->select("SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND column_name IN ('created_at', 'updated_at')") as $col) {
            if (isset($out[$col->t])) $out[$col->t]['timestamps'][] = $col->c;
          }
          return array_values($out);
        `
        break
      case 'sqlsrv':
        phpCode = `
          ${dbSetup}
          $tables = $db->select("SELECT TABLE_NAME as name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME");
          return array_map(fn($t) => ['name' => $t->name, 'references' => [], 'timestamps' => []], $tables);
        `
        break
      default: // mysql
        phpCode = `
          ${dbSetup}
          $out = [];
          foreach ($db->select("SHOW TABLES") as $t) { $arr = (array) $t; $name = reset($arr); $out[$name] = ['name' => $name, 'references' => [], 'timestamps' => []]; }
          foreach ($db->select("SELECT TABLE_NAME AS t, TABLE_ROWS AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()") as $r) {
            if (isset($out[$r->t]) && $r->n !== null) $out[$r->t]['rowCount'] = (int) $r->n;
          }
          foreach ($db->select("SELECT TABLE_NAME AS t, REFERENCED_TABLE_NAME AS r FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL") as $fk) {
            if (isset($out[$fk->t]) && !in_array($fk->r, $out[$fk->t]['references'], true)) $out[$fk->t]['references'][] = $fk->r;
          }
          foreach ($db->select("SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME IN ('created_at', 'updated_at')") as $col) {
            if (isset($out[$col->t])) $out[$col->t]['timestamps'][] = $col->c;
          }
          return array_values($out);
        `
    }

    const result = (await this.executePHP(projectPath, phpCode, sshSettings)) as TableInfo[]
    return result
  }

  /**
   * The labels of the referenced rows a page points at, every foreign-key column in one closure:
   * per request `select key, label from table where key in (…)`, the label column being the
   * first name-like column (name, title, label, email, slug, username, display_name), else the
   * first string column that is not the key. Ids travel as base64 JSON. One map per request, in
   * order; {} where there is no label column.
   */
  async getFkLabels(
    projectPath: string,
    requests: FkLabelRequest[],
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<Record<string, string>[]> {
    if (requests.length === 0) return []
    const dbSetup = this.getDbSetupCode(connectionName, databaseOverride)
    const cacheKeyFor = (table: string) =>
      `${projectPath}|${connectionName ?? ''}|${databaseOverride ?? ''}|${table}`
    const safe = requests.map((r) => {
      const table = r.table.replace(/[^a-zA-Z0-9_]/g, '')
      return {
        table,
        key: r.keyColumn.replace(/[^a-zA-Z0-9_]/g, ''),
        ids: r.ids.slice(0, 1000),
        labelColumn: this.labelColumns.get(cacheKeyFor(table)) ?? null
      }
    })
    const payload = Buffer.from(JSON.stringify(safe)).toString('base64')
    const phpCode = `
      ${dbSetup}
      $reqs = json_decode(base64_decode('${payload}'), true);
      $schema = $db->getSchemaBuilder();
      $out = [];
      foreach ($reqs as $req) {
        $cols = $schema->getColumnListing($req['table']);
        $label = $req['labelColumn'];
        if (!$label || !in_array($label, $cols, true)) {
          $label = null;
          foreach (['name', 'title', 'label', 'email', 'slug', 'username', 'display_name'] as $c) {
            if (in_array($c, $cols, true)) { $label = $c; break; }
          }
          if ($label === null) {
            foreach ($cols as $c) {
              if ($c === $req['key']) continue;
              try { $type = $schema->getColumnType($req['table'], $c); } catch (\\Throwable $e) { continue; }
              if (in_array($type, ['string', 'text', 'varchar', 'char'], true)) { $label = $c; break; }
            }
          }
        }
        if ($label === null) { $out[] = ['labelColumn' => null, 'labels' => new \\stdClass()]; continue; }
        $labels = [];
        try {
          $rows = $db->table($req['table'])->whereIn($req['key'], $req['ids'])->get([$req['key'], $label]);
          foreach ($rows as $row) {
            $v = (string) $row->{$label};
            $labels[(string) $row->{$req['key']}] = mb_strlen($v) > 60 ? mb_substr($v, 0, 60) . '…' : $v;
          }
        } catch (\\Throwable $e) {}
        $out[] = ['labelColumn' => $label, 'labels' => (object) $labels];
      }
      return $out;
    `
    const results = (await this.executePHP(projectPath, phpCode, sshSettings)) as {
      labelColumn: string | null
      labels: Record<string, string>
    }[]
    return safe.map((r, i) => {
      const result = results[i]
      if (!result) return {}
      this.labelColumns.set(cacheKeyFor(r.table), result.labelColumn)
      return result.labels && typeof result.labels === 'object' ? result.labels : {}
    })
  }

  /**
   * The driver's plan for a SELECT (`EXPLAIN …`, `EXPLAIN QUERY PLAN …` on sqlite), its rows as a
   * result. Anything but a select is refused before a process is spawned.
   */
  async explain(
    projectPath: string,
    sql: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<DbQueryResult> {
    const body = sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--.*$/gm, '')
    if (!/^\s*(select|with)\b/i.test(body)) {
      throw new Error('Explain works on a SELECT only')
    }
    const connectionInfo = await this.getConnectionInfo(
      projectPath,
      sshSettings,
      connectionName,
      databaseOverride
    )
    const prefix = connectionInfo.driver === 'sqlite' ? 'EXPLAIN QUERY PLAN ' : 'EXPLAIN '
    const payload = Buffer.from(JSON.stringify({ sql })).toString('base64')
    const phpCode = `
      ${this.getDbSetupCode(connectionName, databaseOverride)}
      $req = json_decode(base64_decode('${payload}'), true);
      $start = microtime(true);
      $rows = array_map(fn($r) => (array) $r, $db->select('${prefix}' . $req['sql']));
      $columns = count($rows) ? array_keys($rows[0]) : [];
      return [
        'columns' => $columns,
        'rows' => $rows,
        'total' => count($rows),
        'page' => 1,
        'perPage' => count($rows),
        'executionTime' => (int) round((microtime(true) - $start) * 1000),
        'sql' => '${prefix}' . $req['sql']
      ];
    `
    return (await this.executePHP(projectPath, phpCode, sshSettings)) as DbQueryResult
  }

  /**
   * One batch of the Activity tab: for each table, the rows created or updated since the cutoff
   * (50 per event). A per-statement timeout of 5 s (mysql, pgsql) turns a slow table into a
   * `skipped: slow` entry; any other failure into `skipped: error`. The request travels as base64
   * JSON; the runId is the process's `-d laradebug.run=…`, so `cancel` reaches it.
   */
  async activityBatch(
    projectPath: string,
    request: ActivityBatchRequest,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<ActivityBatchResult> {
    if (!['seconds', 'minutes', 'hours', 'days'].includes(request.unit)) {
      throw new Error(`Activity: unknown unit ${String(request.unit)}`)
    }
    // The runId lands in a shell command on docker and SSH runs: only the drawer's own shape
    if (!DRAWER_RUN_ID.test(request.runId)) {
      throw new Error('Activity: invalid runId')
    }
    const connectionInfo = await this.getConnectionInfo(
      projectPath,
      sshSettings,
      connectionName,
      databaseOverride
    )
    const dbSetup = this.getDbSetupCode(connectionName, databaseOverride)
    const payload = Buffer.from(
      JSON.stringify({
        tables: request.tables.map((t) => t.replace(/[^a-zA-Z0-9_]/g, '')),
        amount: Math.max(1, Math.floor(Number(request.amount) || 1)),
        unit: request.unit
      })
    ).toString('base64')

    let timeoutOn = ''
    let timeoutOff = ''
    let slowTest = 'false'
    switch (connectionInfo.driver) {
      case 'mysql':
        timeoutOn =
          "try { $db->statement('SET SESSION MAX_EXECUTION_TIME = 5000'); } catch (\\Throwable $e) {}"
        timeoutOff =
          "try { $db->statement('SET SESSION MAX_EXECUTION_TIME = 0'); } catch (\\Throwable $e) {}"
        slowTest =
          "($e->getCode() === 3024 || (int) $e->getCode() === 3024 || strpos($e->getMessage(), '3024') !== false || stripos($e->getMessage(), 'maximum statement execution time') !== false)"
        break
      case 'pgsql':
        timeoutOn =
          "try { $db->statement('SET statement_timeout = 5000'); } catch (\\Throwable $e) {}"
        timeoutOff =
          "try { $db->statement('SET statement_timeout = 0'); } catch (\\Throwable $e) {}"
        slowTest =
          "((string) $e->getCode() === '57014' || stripos($e->getMessage(), 'statement timeout') !== false)"
        break
      default:
        break // sqlite and others: the batch size bounds it
    }

    const phpCode = `
      ${dbSetup}
      $req = json_decode(base64_decode('${payload}'), true);
      $amount = (int) $req['amount'];
      $cutoff = $req['unit'] === 'seconds' ? now()->subSeconds($amount) : ($req['unit'] === 'minutes' ? now()->subMinutes($amount) : ($req['unit'] === 'days' ? now()->subDays($amount) : now()->subHours($amount)));
      $entries = [];
      $skipped = [];
      $limited = [];
      ${timeoutOn}
      foreach ($req['tables'] as $table) {
        try {
          $columns = $db->getSchemaBuilder()->getColumnListing($table);
        } catch (\\Throwable $e) {
          $skipped[] = ['table' => $table, 'reason' => 'error', 'message' => $e->getMessage()];
          continue;
        }
        $hasCreated = in_array('created_at', $columns, true);
        $hasUpdated = in_array('updated_at', $columns, true);
        $key = in_array('id', $columns, true) ? 'id' : ($columns[0] ?? 'id');
        try {
          if ($hasCreated) {
            $rows = $db->table($table)->select($key, 'created_at')->where('created_at', '>=', $cutoff)->orderBy('created_at', 'desc')->limit(50)->get();
            if (count($rows) === 50) $limited[] = $table;
            foreach ($rows as $row) {
              $entries[] = ['tableName' => $table, 'recordId' => $row->{$key}, 'eventType' => 'created', 'timestamp' => \\Carbon\\Carbon::parse($row->created_at)->toIso8601String()];
            }
          }
          if ($hasUpdated) {
            $q = $db->table($table)->select($key, 'updated_at')->where('updated_at', '>=', $cutoff);
            if ($hasCreated) $q->whereColumn('updated_at', '>', 'created_at');
            $rows = $q->orderBy('updated_at', 'desc')->limit(50)->get();
            if (count($rows) === 50 && !in_array($table, $limited, true)) $limited[] = $table;
            foreach ($rows as $row) {
              $entries[] = ['tableName' => $table, 'recordId' => $row->{$key}, 'eventType' => 'updated', 'timestamp' => \\Carbon\\Carbon::parse($row->updated_at)->toIso8601String()];
            }
          }
        } catch (\\Throwable $e) {
          $slow = ${slowTest};
          $skipped[] = ['table' => $table, 'reason' => $slow ? 'slow' : 'error', 'message' => $e->getMessage()];
        }
      }
      ${timeoutOff}
      return ['entries' => $entries, 'skipped' => $skipped, 'limited' => $limited];
    `
    return (await this.executePHP(
      projectPath,
      phpCode,
      sshSettings,
      request.runId
    )) as ActivityBatchResult
  }

  /**
   * The rows of an export: a table's matching rows in its sort (the page query at 10,000 per
   * page), or a query's rows. `capped` says the limit was hit.
   */
  async exportRows(
    projectPath: string,
    request: ExportRequest,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<{ columns: string[]; rows: Record<string, unknown>[]; capped: boolean }> {
    if ('rows' in request) {
      const rows = request.rows.slice(0, this.EXPORT_MAX_ROWS)
      return { columns: request.columns, rows, capped: request.rows.length > this.EXPORT_MAX_ROWS }
    }
    const result = await this.getTableData(
      projectPath,
      request.table,
      {
        page: 1,
        perPage: this.EXPORT_MAX_ROWS,
        orderBy: request.orderBy,
        orderDir: request.orderDir,
        filters: request.filters
      },
      sshSettings,
      connectionName,
      databaseOverride
    )
    const rows = result.rows.slice(0, this.EXPORT_MAX_ROWS)
    return { columns: result.columns, rows, capped: rows.length >= this.EXPORT_MAX_ROWS }
  }

  /**
   * Get columns for a specific table
   */
  async getTableColumns(
    projectPath: string,
    table: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<ColumnInfo[]> {
    const connectionInfo = await this.getConnectionInfo(
      projectPath,
      sshSettings,
      connectionName,
      databaseOverride
    )
    const dbSetup = this.getDbSetupCode(connectionName, databaseOverride)
    const escapedTable = table.replace(/[^a-zA-Z0-9_]/g, '')

    let phpCode: string

    switch (connectionInfo.driver) {
      case 'sqlite':
        phpCode = `
          ${dbSetup}
          $columns = $db->select("PRAGMA table_info(${escapedTable})");
          return array_map(fn($c) => [
            'name' => $c->name,
            'type' => $c->type,
            'nullable' => $c->notnull == 0,
            'default' => $c->dflt_value,
            'isPrimary' => $c->pk == 1
          ], $columns);
        `
        break
      case 'pgsql':
        phpCode = `
          ${dbSetup}
          $columns = $db->select("
            SELECT column_name as name, data_type as type, is_nullable, column_default,
              (SELECT COUNT(*) FROM information_schema.table_constraints tc
               JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
               WHERE tc.table_name = '${escapedTable}' AND tc.constraint_type = 'PRIMARY KEY'
               AND kcu.column_name = c.column_name) as is_primary
            FROM information_schema.columns c
            WHERE table_name = '${escapedTable}'
            ORDER BY ordinal_position
          ");
          return array_map(fn($c) => [
            'name' => $c->name,
            'type' => $c->type,
            'nullable' => $c->is_nullable === 'YES',
            'default' => $c->column_default,
            'isPrimary' => $c->is_primary > 0
          ], $columns);
        `
        break
      default: // mysql
        phpCode = `
          ${dbSetup}
          $columns = $db->select("SHOW COLUMNS FROM \`${escapedTable}\`");
          return array_map(fn($c) => [
            'name' => $c->Field,
            'type' => $c->Type,
            'nullable' => $c->Null === 'YES',
            'default' => $c->Default,
            'isPrimary' => $c->Key === 'PRI'
          ], $columns);
        `
    }

    const result = (await this.executePHP(projectPath, phpCode, sshSettings)) as ColumnInfo[]
    return result
  }

  /**
   * Get foreign key constraints for a table
   */
  async getForeignKeys(
    projectPath: string,
    table: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<ForeignKeyInfo[]> {
    const connectionInfo = await this.getConnectionInfo(
      projectPath,
      sshSettings,
      connectionName,
      databaseOverride
    )
    const dbSetup = this.getDbSetupCode(connectionName, databaseOverride)
    const escapedTable = table.replace(/[^a-zA-Z0-9_]/g, '')

    let phpCode: string

    switch (connectionInfo.driver) {
      case 'sqlite':
        phpCode = `
          ${dbSetup}
          $fks = $db->select("PRAGMA foreign_key_list(${escapedTable})");
          return array_map(fn($fk) => [
            'column' => $fk->from,
            'referencedTable' => $fk->table,
            'referencedColumn' => $fk->to
          ], $fks);
        `
        break
      case 'pgsql':
        phpCode = `
          ${dbSetup}
          $fks = $db->select("
            SELECT
              kcu.column_name as column_name,
              ccu.table_name as referenced_table,
              ccu.column_name as referenced_column
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
              ON tc.constraint_name = kcu.constraint_name
              AND tc.table_schema = kcu.table_schema
            JOIN information_schema.constraint_column_usage ccu
              ON ccu.constraint_name = tc.constraint_name
              AND ccu.table_schema = tc.table_schema
            WHERE tc.constraint_type = 'FOREIGN KEY'
              AND tc.table_name = '${escapedTable}'
          ");
          return array_map(fn($fk) => [
            'column' => $fk->column_name,
            'referencedTable' => $fk->referenced_table,
            'referencedColumn' => $fk->referenced_column
          ], $fks);
        `
        break
      default: // mysql
        phpCode = `
          ${dbSetup}
          $fks = $db->select("
            SELECT
              COLUMN_NAME as column_name,
              REFERENCED_TABLE_NAME as referenced_table,
              REFERENCED_COLUMN_NAME as referenced_column
            FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = '${escapedTable}'
              AND REFERENCED_TABLE_NAME IS NOT NULL
          ");
          return array_map(fn($fk) => [
            'column' => $fk->column_name,
            'referencedTable' => $fk->referenced_table,
            'referencedColumn' => $fk->referenced_column
          ], $fks);
        `
    }

    const result = (await this.executePHP(projectPath, phpCode, sshSettings)) as ForeignKeyInfo[]
    return result
  }

  /**
   * Get paginated data from a table
   */
  async getTableData(
    projectPath: string,
    table: string,
    options: QueryOptions,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<DbQueryResult> {
    const { page = 1, orderBy = '', orderDir = 'asc', filters = [] } = options
    // Enforce max rows limit to prevent loading huge datasets
    const perPage = Math.min(
      options.perPage || 25,
      Math.max(this.MAX_ROWS_PER_PAGE, this.EXPORT_MAX_ROWS)
    )

    const escapedTable = table.replace(/[^a-zA-Z0-9_]/g, '')
    const escapedOrderBy = orderBy.replace(/[^a-zA-Z0-9_]/g, '')
    const escapedOrderDir = orderDir === 'desc' ? 'desc' : 'asc'
    const offset = (page - 1) * perPage
    const dbSetup = this.getDbSetupCode(connectionName, databaseOverride)

    // Filters travel as base64 JSON and are applied by the PHP below, so a
    // filter value is never part of the PHP source. A value can come straight
    // from a table cell (foreign-key jump), which makes it untrusted input.
    const filterPayload = filters.map((f) => {
      if (!FILTER_OPERATORS.has(f.operator)) {
        throw new Error(`Unsupported filter operator: ${String(f.operator).slice(0, 40)}`)
      }
      return {
        column: f.column.replace(/[^a-zA-Z0-9_]/g, ''),
        operator: f.operator,
        value: f.value ?? ''
      }
    })
    const filtersBase64 = Buffer.from(JSON.stringify(filterPayload)).toString('base64')

    // Build orderBy clause (only if column specified)
    const orderByCode = escapedOrderBy ? `->orderBy('${escapedOrderBy}', '${escapedOrderDir}')` : ''

    const phpCode = `
      ${dbSetup}
      $startTime = microtime(true);
      $filters = json_decode(base64_decode('${filtersBase64}'), true);
      $query = $db->table('${escapedTable}');
      foreach ($filters as $filter) {
        if ($filter['operator'] === 'is null') {
          $query->whereNull($filter['column']);
        } elseif ($filter['operator'] === 'is not null') {
          $query->whereNotNull($filter['column']);
        } elseif ($filter['operator'] === 'in') {
          $query->whereIn($filter['column'], array_map('trim', explode(',', $filter['value'])));
        } elseif ($filter['operator'] === 'like') {
          $query->where($filter['column'], 'like', '%' . $filter['value'] . '%');
        } else {
          $query->where($filter['column'], $filter['operator'], $filter['value']);
        }
      }
      $total = $query->count();
      $rows = $query
        ${orderByCode}
        ->limit(${perPage})
        ->offset(${offset})
        ->get()
        ->toArray();
      $executionTime = round((microtime(true) - $startTime) * 1000);
      $columns = array_keys((array)($rows[0] ?? []));
      return [
        'columns' => $columns,
        'rows' => array_map(fn($r) => (array)$r, $rows),
        'total' => $total,
        'page' => ${page},
        'perPage' => ${perPage},
        'executionTime' => $executionTime,
        'sql' => $query->toSql()
      ];
    `

    const result = (await this.executePHP(projectPath, phpCode, sshSettings)) as DbQueryResult
    return result
  }

  /**
   * Execute raw SQL query
   */
  async executeRawSql(
    projectPath: string,
    sql: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<DbQueryResult> {
    // Escape the SQL for PHP string
    const escapedSql = sql.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    const dbSetup = this.getDbSetupCode(connectionName, databaseOverride)

    const phpCode = `
      ${dbSetup}
      $startTime = microtime(true);
      $sql = '${escapedSql}';
      $isSelect = preg_match('/^\\s*(SELECT|SHOW|DESCRIBE|EXPLAIN|PRAGMA)/i', $sql);

      if ($isSelect) {
        $rows = $db->select($sql);
        $rows = array_map(fn($r) => (array)$r, $rows);
        $columns = array_keys($rows[0] ?? []);
        $total = count($rows);
      } else {
        $affected = $db->statement($sql);
        $rows = [['affected_rows' => $affected ? 1 : 0]];
        $columns = ['affected_rows'];
        $total = 1;
      }

      $executionTime = round((microtime(true) - $startTime) * 1000);
      return [
        'columns' => $columns,
        'rows' => $rows,
        'total' => $total,
        'page' => 1,
        'perPage' => $total,
        'executionTime' => $executionTime,
        'sql' => $sql
      ];
    `

    const result = (await this.executePHP(projectPath, phpCode, sshSettings)) as DbQueryResult
    return result
  }

  /**
   * One table as the model reads it: columns, foreign keys, the approximate row count and
   * timestamp columns — from the drawer's readers. A table that is not in the list is an error
   * the model can read, never a query against a name it made up.
   */
  async describeTable(ctx: DbToolContext, table: string): Promise<TableDescription> {
    const key = `${ctx.projectPath}|${ctx.connection ?? ''}|${ctx.database ?? ''}`
    const cached = this.tablesCache.get(key)
    const tables =
      cached && Date.now() - cached.at < 60_000
        ? cached.tables
        : await this.getTables(ctx.projectPath, ctx.ssh, ctx.connection, ctx.database)
    this.tablesCache.set(key, {
      at: cached && tables === cached.tables ? cached.at : Date.now(),
      tables
    })
    const info = tables.find((t) => t.name === table)
    if (!info) throw new Error(`No table named ${table}`)
    const [columns, foreignKeys] = await Promise.all([
      this.getTableColumns(ctx.projectPath, table, ctx.ssh, ctx.connection, ctx.database),
      this.getForeignKeys(ctx.projectPath, table, ctx.ssh, ctx.connection, ctx.database)
    ])
    return {
      table,
      columns,
      foreignKeys,
      rowCount: info.rowCount ?? null,
      timestamps: info.timestamps ?? []
    }
  }

  /**
   * A read for the model: SELECT, SHOW, EXPLAIN, DESCRIBE or a PRAGMA lookup, one statement,
   * through a cursor so at most `limit` rows ever cross; cells cut at 200 characters. The SQL
   * reaches PHP as base64 JSON. Anything else is refused before it runs.
   */
  async queryForModel(ctx: DbToolContext, sql: string, limit = 50): Promise<ModelQueryResult> {
    const kind = statementKind(sql)
    if (kind !== 'read') {
      throw new Error(
        kind === 'multi'
          ? 'One statement at a time'
          : 'Only SELECT, SHOW, EXPLAIN, DESCRIBE and PRAGMA reads run here; writes go through database_write'
      )
    }
    const dbSetup = this.getDbSetupCode(ctx.connection, ctx.database)
    // SELECT / WITH / VALUES are capped by the database itself; SHOW, EXPLAIN, PRAGMA are short
    const body = sql.trim().replace(/;\s*$/, '')
    const capped = /^(?:\s|\/\*[\s\S]*?\*\/|--[^\n]*\n)*(select|with|values)\b/i.test(body)
      ? `select * from (${body}) laradebug_q limit ${limit + 1}`
      : body
    const payload = Buffer.from(JSON.stringify({ sql: capped, limit })).toString('base64')
    // The database refuses writes, whatever the classifier missed: a read-only transaction that
    // is always rolled back (MySQL, Postgres), query_only (SQLite). Plain PDO so the cursor is
    // closed before the rollback and MySQL does not buffer the whole result.
    const phpCode = `
      ${dbSetup}
      $req = json_decode(base64_decode('${payload}'), true);
      $driver = $db->getDriverName();
      $pdo = $db->getPdo();
      $start = microtime(true);
      $rows = [];
      $truncated = false;
      $stmt = null;
      try {
        if ($driver === 'mysql') {
          $pdo->setAttribute(\\PDO::MYSQL_ATTR_USE_BUFFERED_QUERY, false);
          try { $pdo->exec('SET SESSION MAX_EXECUTION_TIME = 5000'); } catch (\\Throwable $e) {}
          $pdo->exec('START TRANSACTION READ ONLY');
        } elseif ($driver === 'pgsql') {
          $pdo->exec('BEGIN');
          $pdo->exec('SET TRANSACTION READ ONLY');
          $pdo->exec('SET LOCAL statement_timeout = 5000');
        } elseif ($driver === 'sqlite') {
          $pdo->exec('PRAGMA query_only = ON');
        } else {
          throw new \\RuntimeException('Reads for the assistant are not supported on ' . $driver);
        }
        $stmt = $pdo->prepare($req['sql']);
        $stmt->execute();
        $i = 0;
        while (($row = $stmt->fetch(\\PDO::FETCH_ASSOC)) !== false) {
          if (++$i > $req['limit']) { $truncated = true; break; }
          foreach ($row as $k => $v) {
            if (is_string($v) && strlen($v) > 200) { $row[$k] = substr($v, 0, 200) . '…'; }
          }
          $rows[] = $row;
        }
      } finally {
        if ($stmt) { try { $stmt->closeCursor(); } catch (\\Throwable $e) {} }
        if ($driver === 'mysql' || $driver === 'pgsql') { try { $pdo->exec('ROLLBACK'); } catch (\\Throwable $e) {} }
        if ($driver === 'mysql') { try { $pdo->exec('SET SESSION MAX_EXECUTION_TIME = 0'); } catch (\\Throwable $e) {} }
        if ($driver === 'sqlite') { try { $pdo->exec('PRAGMA query_only = OFF'); } catch (\\Throwable $e) {} }
      }
      $ms = round((microtime(true) - $start) * 1000, 1);
      $columns = count($rows) ? array_keys($rows[0]) : [];
      return ['columns' => $columns, 'rows' => $rows, 'total' => count($rows), 'truncated' => $truncated, 'ms' => $ms];
    `
    const result = (await this.executePHP(ctx.projectPath, phpCode, ctx.ssh)) as Omit<
      ModelQueryResult,
      'total'
    > & { total?: number }
    return {
      columns: result.columns ?? [],
      rows: result.rows ?? [],
      total: result.total ?? result.rows?.length ?? 0,
      truncated: !!result.truncated,
      ms: Number(result.ms ?? 0)
    }
  }

  /** For the migration service: a closure body through the runner, what it returned */
  runResult(projectPath: string, code: string, sshSettings?: SshSettings): Promise<unknown> {
    return this.executePHP(projectPath, code, sshSettings)
  }

  /** A migration changed the schema: the model's describe reads the tables list again */
  forgetTables(ctx: DbToolContext): void {
    this.tablesCache.delete(`${ctx.projectPath}|${ctx.connection ?? ''}|${ctx.database ?? ''}`)
  }

  /** The production gate for a connection: what it reads, the SSH target and the project's switches */
  async assess(
    ctx: DbToolContext
  ): Promise<{ assessment: EnvironmentAssessment; allowWrites: boolean }> {
    const facts = await this.environment(ctx)
    const switches = projectService.getProjectByPath(ctx.projectPath)?.production
    return {
      assessment: assessEnvironment({
        ...facts,
        sshEnvironment: ctx.ssh?.environment ?? null,
        treatAsProduction: !!switches?.treatAs
      }),
      allowWrites: !!switches?.allowWrites
    }
  }

  /**
   * APP_ENV and where the drawer's connection points, for the production gate. Read at most once a
   * minute per connection; a failed read is all nulls (unknown), which the gate treats as production.
   */
  async environment(
    ctx: DbToolContext
  ): Promise<{ appEnv: string | null; host: string | null; database: string | null }> {
    const key = `${ctx.projectPath}|${ctx.ssh?.host ?? ''}|${ctx.connection ?? ''}|${ctx.database ?? ''}`
    const cached = this.environmentCache.get(key)
    if (cached && Date.now() - cached.at < 60_000) return cached.facts
    const phpCode = `
      ${this.getDbSetupCode(ctx.connection, ctx.database)}
      $host = $db->getConfig('host');
      if (is_array($host)) { $host = implode(',', $host); }
      return ['env' => (string) app()->environment(), 'host' => $host === null ? null : (string) $host,
        'database' => (string) $db->getDatabaseName()];
    `
    try {
      const r = (await this.executePHP(ctx.projectPath, phpCode, ctx.ssh)) as {
        env?: string
        host?: string | null
        database?: string
      }
      const facts = {
        appEnv: typeof r?.env === 'string' && r.env ? r.env : null,
        host: r?.host || null,
        database: r?.database || null
      }
      this.environmentCache.set(key, { at: Date.now(), facts })
      return facts
    } catch (error) {
      logger.warn('Environment not read:', error)
      return { appEnv: null, host: null, database: null }
    }
  }

  /**
   * Runs one write in a transaction: rolled back (the dry run) or committed (after the user said
   * so). The dry run is skipped where a rollback cannot undo it (MySQL tables that are not InnoDB,
   * tables with triggers), and a MySQL rollback that warns it could not undo everything is
   * reported. The driver refuses a second statement (no emulated prepares), every driver gets a
   * statement and lock timeout, and a commit that would change another number of rows than the
   * card showed is rolled back.
   */
  private async runWrite(
    ctx: DbToolContext,
    sql: string,
    commit: boolean,
    expected: number | null
  ): Promise<{ affected: number | null; ms: number; notDryRun: string | null }> {
    if (!writeVerb(sql)) {
      throw new Error(
        'Only one UPDATE, DELETE or INSERT statement runs here; ask the user to run anything else'
      )
    }
    const dbSetup = this.getDbSetupCode(ctx.connection, ctx.database)
    const payload = Buffer.from(JSON.stringify({ sql, tables: tablesIn(sql), expected })).toString(
      'base64'
    )
    const phpCode = `
      ${dbSetup}
      $req = json_decode(base64_decode('${payload}'), true);
      $commit = ${commit ? 'true' : 'false'};
      $pdo = $db->getPdo();
      $driver = $db->getDriverName();
      try { $pdo->setAttribute(\\PDO::ATTR_EMULATE_PREPARES, false); } catch (\\Throwable $e) {}
      if ($driver === 'mysql') {
        $schema = $db->getDatabaseName();
        foreach ($req['tables'] as $t) {
          $name = strpos($t, '.') !== false ? substr($t, strrpos($t, '.') + 1) : $t;
          $engine = $db->selectOne('select ENGINE as e from information_schema.TABLES where TABLE_SCHEMA = ? and TABLE_NAME = ?', [$schema, $name]);
          $triggers = $db->selectOne('select count(*) as n from information_schema.TRIGGERS where EVENT_OBJECT_SCHEMA = ? and EVENT_OBJECT_TABLE = ?', [$schema, $name]);
          if (!$commit && $engine && strtoupper((string) $engine->e) !== 'INNODB') {
            return ['affected' => null, 'ms' => 0, 'notDryRun' => $name . ' uses ' . $engine->e . ', which cannot roll back'];
          }
          if (!$commit && $triggers && (int) $triggers->n > 0) {
            return ['affected' => null, 'ms' => 0, 'notDryRun' => $name . ' has triggers that might write where a rollback cannot reach'];
          }
        }
        try { $pdo->exec('SET SESSION innodb_lock_wait_timeout = 5'); } catch (\\Throwable $e) {}
      } elseif ($driver === 'sqlite') {
        try { $pdo->exec('PRAGMA busy_timeout = 3000'); } catch (\\Throwable $e) {}
      }
      $start = microtime(true);
      $db->beginTransaction();
      try {
        if ($driver === 'pgsql') {
          $pdo->exec('SET LOCAL statement_timeout = 5000');
          $pdo->exec('SET LOCAL lock_timeout = 3000');
        }
        $n = $db->affectingStatement($req['sql']);
        if ($commit && $req['expected'] !== null && $n !== $req['expected']) {
          $db->rollBack();
          throw new \\RuntimeException('the statement now changes ' . $n . ' rows (the card said ' . $req['expected'] . '); nothing was changed — propose it again');
        }
        if ($commit) { $db->commit(); } else { $db->rollBack(); }
      } catch (\\Throwable $e) {
        try { if ($db->transactionLevel() > 0) { $db->rollBack(); } } catch (\\Throwable $ignored) {}
        throw $e;
      }
      $notDryRun = null;
      if (!$commit && $driver === 'mysql') {
        foreach ($db->select('SHOW WARNINGS') as $w) {
          if ((int) $w->Code === 1196) { $notDryRun = 'the rollback could not undo everything: the change may already be in the database'; }
        }
      }
      return ['affected' => $n, 'ms' => round((microtime(true) - $start) * 1000, 1), 'notDryRun' => $notDryRun];
    `
    const result = (await this.executePHP(ctx.projectPath, phpCode, ctx.ssh)) as {
      affected: number | null
      ms: number
      notDryRun?: string | null
    }
    return {
      affected:
        result.affected === null || result.affected === undefined ? null : Number(result.affected),
      ms: Number(result.ms ?? 0),
      notDryRun: result.notDryRun ?? null
    }
  }

  /** A write the model proposed, run and rolled back so the card can say how many rows it changes */
  dryRun(
    ctx: DbToolContext,
    sql: string
  ): Promise<{ affected: number | null; ms: number; notDryRun: string | null }> {
    return this.runWrite(ctx, sql, false, null)
  }

  /** The same write for real, after Commit — held to the count the card showed when there was one */
  async affecting(
    ctx: DbToolContext,
    sql: string,
    expected: number | null = null
  ): Promise<{ affected: number; ms: number }> {
    const r = await this.runWrite(ctx, sql, true, expected)
    return { affected: r.affected ?? 0, ms: r.ms }
  }

  /** One DDL statement for real (break glass only): no transaction — MySQL commits DDL on its own */
  async runDdl(ctx: DbToolContext, sql: string): Promise<{ ms: number }> {
    if (!singleDdl(sql)) throw new Error('Only one DDL statement runs here')
    const payload = Buffer.from(JSON.stringify({ sql })).toString('base64')
    const phpCode = `
      ${this.getDbSetupCode(ctx.connection, ctx.database)}
      $req = json_decode(base64_decode('${payload}'), true);
      $driver = $db->getDriverName();
      $pdo = $db->getPdo();
      try { $pdo->setAttribute(\\PDO::ATTR_EMULATE_PREPARES, false); } catch (\\Throwable $e) {}
      if ($driver === 'mysql') { try { $pdo->exec('SET SESSION lock_wait_timeout = 10'); } catch (\\Throwable $e) {} }
      if ($driver === 'pgsql') { try { $pdo->exec('SET lock_timeout = 10000'); } catch (\\Throwable $e) {} }
      if ($driver === 'sqlite') { try { $pdo->exec('PRAGMA busy_timeout = 3000'); } catch (\\Throwable $e) {} }
      $start = microtime(true);
      $db->statement($req['sql']);
      return ['ms' => round((microtime(true) - $start) * 1000, 1)];
    `
    const r = (await this.executePHP(ctx.projectPath, phpCode, ctx.ssh)) as { ms?: number }
    return { ms: Number(r?.ms ?? 0) }
  }

  /**
   * Commit pending changes (inserts, updates, deletes) in a single DB transaction
   */
  async commitChanges(
    projectPath: string,
    payload: DatabaseCommitPayload,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<DatabaseCommitResult> {
    for (const update of payload.updates) {
      assertPrimaryKey(update.primaryKey, 'update')
    }
    for (const del of payload.deletes) {
      assertPrimaryKey(del.primaryKey, 'delete')
    }

    const escapedTable = payload.table.replace(/[^a-zA-Z0-9_]/g, '')
    const dbSetup = this.getDbSetupCode(connectionName, databaseOverride)

    // Base64 encode the payload to avoid shell escaping issues
    const payloadJson = JSON.stringify({
      inserts: payload.inserts,
      updates: payload.updates,
      deletes: payload.deletes
    })
    const payloadBase64 = Buffer.from(payloadJson).toString('base64')

    const phpCode = `
      ${dbSetup}
      $startTime = microtime(true);
      $payload = json_decode(base64_decode('${payloadBase64}'), true);
      $errors = [];
      $insertedCount = 0;
      $updatedCount = 0;
      $deletedCount = 0;

      try {
        $db->beginTransaction();

        foreach ($payload['inserts'] ?? [] as $insert) {
          try {
            $values = collect($insert['values'])->filter(fn($v, $k) => $v !== null || true)->toArray();
            $db->table('${escapedTable}')->insert($values);
            $insertedCount++;
          } catch (\\Exception $e) {
            $errors[] = 'Insert failed: ' . $e->getMessage();
          }
        }

        foreach ($payload['updates'] ?? [] as $update) {
          try {
            if (empty($update['primaryKey'])) {
              throw new \\RuntimeException('row has no primary key');
            }
            $query = $db->table('${escapedTable}');
            foreach ($update['primaryKey'] as $col => $val) {
              $query->where($col, '=', $val);
            }
            $query->update($update['changes']);
            $updatedCount++;
          } catch (\\Exception $e) {
            $errors[] = 'Update failed: ' . $e->getMessage();
          }
        }

        foreach ($payload['deletes'] ?? [] as $delete) {
          try {
            if (empty($delete['primaryKey'])) {
              throw new \\RuntimeException('row has no primary key');
            }
            $query = $db->table('${escapedTable}');
            foreach ($delete['primaryKey'] as $col => $val) {
              $query->where($col, '=', $val);
            }
            $query->delete();
            $deletedCount++;
          } catch (\\Exception $e) {
            $errors[] = 'Delete failed: ' . $e->getMessage();
          }
        }

        if (count($errors) > 0) {
          $db->rollBack();
          return [
            'success' => false,
            'insertedCount' => 0,
            'updatedCount' => 0,
            'deletedCount' => 0,
            'errors' => $errors,
            'executionTime' => round((microtime(true) - $startTime) * 1000)
          ];
        }

        $db->commit();

        return [
          'success' => true,
          'insertedCount' => $insertedCount,
          'updatedCount' => $updatedCount,
          'deletedCount' => $deletedCount,
          'errors' => [],
          'executionTime' => round((microtime(true) - $startTime) * 1000)
        ];
      } catch (\\Exception $e) {
        $db->rollBack();
        return [
          'success' => false,
          'insertedCount' => 0,
          'updatedCount' => 0,
          'deletedCount' => 0,
          'errors' => [$e->getMessage()],
          'executionTime' => round((microtime(true) - $startTime) * 1000)
        ];
      }
    `

    const result = (await this.executePHP(
      projectPath,
      phpCode,
      sshSettings
    )) as DatabaseCommitResult
    return result
  }
}

// Export singleton instance
export const databaseService = new DatabaseService()
