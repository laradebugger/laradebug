import * as fs from 'fs/promises'
import * as path from 'path'
import { buildRunnerSource } from '../utils/runnerSource'
import { phpRunner } from './PhpRunner'
import { logger } from './LoggerService'
import { projectService } from './ProjectService'
import { settingsService } from './SettingsService'
import type {
  TableInfo,
  ColumnInfo,
  ConnectionInfo,
  QueryOptions,
  DbQueryResult,
  ActivityTimelineOptions,
  ActivityTimelineResult,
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
  'is not null'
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

export class DatabaseService {
  private readonly DEFAULT_TIMEOUT_MS = 30000
  /** The label column found for a referenced table, per connection, so later pages skip the search */
  private labelColumns = new Map<string, string | null>()
  private readonly MAX_ROWS_PER_PAGE = 1000

  /**
   * Run a closure body (ending in `return …`) through the runner and return what it returned.
   * The runner emits the value as a `result` record, so anything else the project prints is ignored.
   */
  private async executePHP(
    projectPath: string,
    code: string,
    sshSettings?: SshSettings
  ): Promise<unknown> {
    const source = buildRunnerSource(code, {
      mode: 'result',
      captureSql: false,
      captureHttp: false
    })
    const project = sshSettings ? null : projectService.getProjectByPath(projectPath)
    const timeoutMs = settingsService.get('defaultTimeout') ?? this.DEFAULT_TIMEOUT_MS

    const outcome = await phpRunner.run({
      runId: `db-${crypto.randomUUID()}`,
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
      const safeDb = databaseOverride.replace(/'/g, "\\'")
      return `
        config(['database.connections._temp_browse' => array_merge(
          config('database.connections.${safeName}'),
          ['database' => '${safeDb}']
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

  /**
   * Get database connection info from .env file
   */
  async getConnectionInfo(
    projectPath: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<ConnectionInfo> {
    // When a specific connection or database override is requested, use tinker to get info
    if (sshSettings || connectionName || databaseOverride) {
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
        return {
          driver: result.driver as ConnectionInfo['driver'],
          database: result.database
        }
      } catch {
        return { driver: 'mysql', database: '' }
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
   * The labels of the referenced rows a page points at: `select key, label from table where key
   * in (…)`, the label column being the first name-like column (name, title, label, email, slug,
   * username, display_name), else the first string column that is not the key. Ids travel as
   * base64 JSON. No label column → {}.
   */
  async getFkLabels(
    projectPath: string,
    request: FkLabelRequest,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<Record<string, string>> {
    const dbSetup = this.getDbSetupCode(connectionName, databaseOverride)
    const safeTable = request.table.replace(/[^a-zA-Z0-9_]/g, '')
    const safeKey = request.keyColumn.replace(/[^a-zA-Z0-9_]/g, '')
    const cacheKey = `${projectPath}|${connectionName ?? ''}|${databaseOverride ?? ''}|${safeTable}`
    const cached = this.labelColumns.get(cacheKey) ?? null
    const payload = Buffer.from(
      JSON.stringify({
        table: safeTable,
        key: safeKey,
        ids: request.ids.slice(0, 1000),
        labelColumn: cached
      })
    ).toString('base64')
    const phpCode = `
      ${dbSetup}
      $req = json_decode(base64_decode('${payload}'), true);
      $schema = $db->getSchemaBuilder();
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
      if ($label === null) return ['labelColumn' => null, 'labels' => new \\stdClass()];
      $rows = $db->table($req['table'])->whereIn($req['key'], $req['ids'])->get([$req['key'], $label]);
      $labels = [];
      foreach ($rows as $row) {
        $v = (string) $row->{$label};
        $labels[(string) $row->{$req['key']}] = mb_strlen($v) > 60 ? mb_substr($v, 0, 60) . '…' : $v;
      }
      return ['labelColumn' => $label, 'labels' => (object) $labels];
    `
    const result = (await this.executePHP(projectPath, phpCode, sshSettings)) as {
      labelColumn: string | null
      labels: Record<string, string>
    }
    this.labelColumns.set(cacheKey, result.labelColumn)
    return result.labels && typeof result.labels === 'object' ? result.labels : {}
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
    const perPage = Math.min(options.perPage || 25, this.MAX_ROWS_PER_PAGE)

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
   * Get recent activity across all tables based on created_at/updated_at timestamps
   */
  async getRecentActivity(
    projectPath: string,
    options: ActivityTimelineOptions = {},
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<ActivityTimelineResult> {
    const { hoursBack = 1, limit = 100 } = options

    const connectionInfo = await this.getConnectionInfo(
      projectPath,
      sshSettings,
      connectionName,
      databaseOverride
    )
    const dbSetup = this.getDbSetupCode(connectionName, databaseOverride)

    // Build driver-specific table listing query
    let getTablesCode: string
    switch (connectionInfo.driver) {
      case 'sqlite':
        getTablesCode = `
          $tableResults = $db->select("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
          $tableNames = array_map(fn($t) => $t->name, $tableResults);
        `
        break
      case 'pgsql':
        getTablesCode = `
          $tableResults = $db->select("SELECT tablename as name FROM pg_catalog.pg_tables WHERE schemaname = 'public' ORDER BY tablename");
          $tableNames = array_map(fn($t) => $t->name, $tableResults);
        `
        break
      default: // mysql
        getTablesCode = `
          $tableResults = $db->select("SHOW TABLES");
          $tableNames = array_map(function($t) {
            $arr = (array)$t;
            return reset($arr);
          }, $tableResults);
        `
    }

    // Build driver-specific column detection query
    let columnDetectionCode: string
    switch (connectionInfo.driver) {
      case 'sqlite':
        // SQLite doesn't have INFORMATION_SCHEMA, fall back to per-table PRAGMA
        columnDetectionCode = `
          $tableColumns = [];
          foreach ($tableNames as $t) {
            try {
              $cols = $db->select("PRAGMA table_info(" . $t . ")");
              $colNames = array_map(fn($c) => $c->name, $cols);
              $tableColumns[$t] = $colNames;
            } catch (\\Exception $e) {}
          }
        `
        break
      case 'pgsql':
        columnDetectionCode = `
          $tableColumns = [];
          $allCols = $db->select("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name IN ('created_at', 'updated_at', 'id')");
          foreach ($allCols as $col) {
            $tableColumns[$col->table_name][] = $col->column_name;
          }
        `
        break
      default: // mysql
        columnDetectionCode = `
          $tableColumns = [];
          $allCols = $db->select("SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME IN ('created_at', 'updated_at', 'id')");
          foreach ($allCols as $col) {
            $tableColumns[$col->TABLE_NAME][] = $col->COLUMN_NAME;
          }
        `
    }

    const phpCode = `
      ${dbSetup}
      $startTime = microtime(true);
      $hoursBack = ${hoursBack};
      $limit = ${limit};
      $maxTables = 30;
      $cutoff = now()->subHours($hoursBack);
      $activities = collect();

      // Get all tables
      ${getTablesCode}

      // System tables to skip
      $skipTables = ['migrations', 'failed_jobs', 'password_resets', 'password_reset_tokens', 'personal_access_tokens', 'cache', 'cache_locks', 'jobs', 'job_batches', 'sessions', 'telescope_entries', 'telescope_entries_tags', 'telescope_monitoring'];

      // Filter out system tables
      $tableNames = array_values(array_filter($tableNames, fn($t) => !in_array($t, $skipTables)));

      // Batch column detection (single query instead of N+1)
      ${columnDetectionCode}

      $processedTables = 0;
      foreach ($tableNames as $table) {
        if ($processedTables >= $maxTables) break;

        $columns = $tableColumns[$table] ?? [];
        $hasCreatedAt = in_array('created_at', $columns);
        $hasUpdatedAt = in_array('updated_at', $columns);

        if (!$hasCreatedAt && !$hasUpdatedAt) continue;
        $processedTables++;

        // Try to detect primary key - default to 'id'
        $primaryKey = in_array('id', $columns) ? 'id' : 'id';

        // Fetch created records
        if ($hasCreatedAt) {
          try {
            $created = $db->table($table)
              ->select($primaryKey, 'created_at')
              ->where('created_at', '>=', $cutoff)
              ->orderBy('created_at', 'desc')
              ->limit(50)
              ->get();

            foreach ($created as $row) {
              $activities->push([
                'tableName' => $table,
                'recordId' => $row->$primaryKey,
                'eventType' => 'created',
                'timestamp' => $row->created_at
              ]);
            }
          } catch (\\Exception $e) {
            // Skip this table on error
          }
        }

        // Fetch updated records (where updated_at > created_at to avoid duplicates)
        if ($hasUpdatedAt && $hasCreatedAt) {
          try {
            $updated = $db->table($table)
              ->select($primaryKey, 'updated_at')
              ->where('updated_at', '>=', $cutoff)
              ->whereColumn('updated_at', '>', 'created_at')
              ->orderBy('updated_at', 'desc')
              ->limit(50)
              ->get();

            foreach ($updated as $row) {
              $activities->push([
                'tableName' => $table,
                'recordId' => $row->$primaryKey,
                'eventType' => 'updated',
                'timestamp' => $row->updated_at
              ]);
            }
          } catch (\\Exception $e) {
            // Skip on error
          }
        } elseif ($hasUpdatedAt) {
          // Table only has updated_at
          try {
            $updated = $db->table($table)
              ->select($primaryKey, 'updated_at')
              ->where('updated_at', '>=', $cutoff)
              ->orderBy('updated_at', 'desc')
              ->limit(50)
              ->get();

            foreach ($updated as $row) {
              $activities->push([
                'tableName' => $table,
                'recordId' => $row->$primaryKey,
                'eventType' => 'updated',
                'timestamp' => $row->updated_at
              ]);
            }
          } catch (\\Exception $e) {
            // Skip on error
          }
        }
      }

      // Sort by timestamp and limit
      $result = $activities
        ->sortByDesc('timestamp')
        ->take($limit)
        ->values()
        ->toArray();

      $executionTime = round((microtime(true) - $startTime) * 1000);

      return [
        'entries' => $result,
        'executionTime' => $executionTime
      ];
    `

    const result = (await this.executePHP(
      projectPath,
      phpCode,
      sshSettings
    )) as ActivityTimelineResult
    return result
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
