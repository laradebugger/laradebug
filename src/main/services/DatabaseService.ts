import { spawn } from 'child_process'
import * as fs from 'fs/promises'
import * as path from 'path'
import { validateDockerSettings, buildTinkerCommand } from '../utils'
import { validateSshSettings } from '../utils/validateDockerSettings'
import { buildSshTinkerCommand } from '../utils/tinkerCommand'
import { logger } from './LoggerService'
import { projectService } from './ProjectService'
import type {
  TableInfo,
  ColumnInfo,
  ConnectionInfo,
  QueryOptions,
  DbQueryResult,
  ActivityTimelineOptions,
  ActivityTimelineResult,
  SshSettings
} from '../../shared/types'

export class DatabaseService {
  private readonly DEFAULT_TIMEOUT_MS = 30000
  private readonly MAX_ROWS_PER_PAGE = 1000

  /**
   * Execute PHP code via artisan tinker and return JSON result
   */
  private async executePHP(projectPath: string, code: string, sshSettings?: SshSettings): Promise<unknown> {
    // Wrap code to output JSON
    const wrappedCode = `echo json_encode((function() { ${code} })());`

    let command: string
    let args: string[]
    let options: { env?: NodeJS.ProcessEnv; cwd?: string }

    if (sshSettings) {
      // Execute via SSH on remote server
      validateSshSettings(sshSettings)
      const tinkerCmd = buildSshTinkerCommand(wrappedCode, sshSettings)
      command = tinkerCmd.command
      args = tinkerCmd.args
      options = tinkerCmd.options
    } else {
      // Execute locally (with optional Docker)
      const project = projectService.getProjectByPath(projectPath)
      const dockerSettings = project?.docker
      validateDockerSettings(projectPath, dockerSettings)
      const tinkerCmd = buildTinkerCommand(projectPath, wrappedCode, dockerSettings)
      command = tinkerCmd.command
      args = tinkerCmd.args
      options = tinkerCmd.options
    }

    return new Promise((resolve, reject) => {

      const childProc = spawn(command, args, options)

      let stdout = ''
      let stderr = ''

      childProc.stdout?.on('data', (data) => {
        stdout += data.toString()
      })

      childProc.stderr?.on('data', (data) => {
        stderr += data.toString()
      })

      childProc.on('close', (exitCode) => {
        if (exitCode !== 0) {
          logger.error('Database PHP execution failed:', stderr)
          reject(new Error(stderr.trim() || `Process exited with code ${exitCode}`))
          return
        }

        try {
          // Clean up any tinker warning messages
          const cleanOutput = stdout
            .trim()
            .replace(/^\[!\].*?Tinker session\.?\s*\n?/gm, '')
            .trim()

          const result = JSON.parse(cleanOutput)
          resolve(result)
        } catch (err) {
          logger.error('Failed to parse PHP output:', stdout)
          reject(new Error(`Failed to parse output: ${stdout}`))
        }
      })

      childProc.on('error', (err) => {
        reject(err)
      })

      // Timeout handler
      setTimeout(() => {
        if (!childProc.killed) {
          childProc.kill()
          reject(new Error(`Execution timeout (${this.DEFAULT_TIMEOUT_MS / 1000}s)`))
        }
      }, this.DEFAULT_TIMEOUT_MS)
    })
  }

  /**
   * Get database connection info from .env file
   */
  async getConnectionInfo(projectPath: string, sshSettings?: SshSettings): Promise<ConnectionInfo> {
    if (sshSettings) {
      // Get connection info from remote via PHP/tinker
      try {
        const phpCode = `
          $driver = config('database.default');
          $database = config('database.connections.' . $driver . '.database');
          return ['driver' => $driver, 'database' => $database];
        `
        const result = await this.executePHP(projectPath, phpCode, sshSettings) as { driver: string; database: string }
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
  async getTables(projectPath: string, sshSettings?: SshSettings): Promise<TableInfo[]> {
    const connectionInfo = await this.getConnectionInfo(projectPath, sshSettings)

    let phpCode: string

    switch (connectionInfo.driver) {
      case 'sqlite':
        phpCode = `
          $tables = DB::select("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
          return array_map(fn($t) => ['name' => $t->name], $tables);
        `
        break
      case 'pgsql':
        phpCode = `
          $tables = DB::select("SELECT tablename as name FROM pg_catalog.pg_tables WHERE schemaname = 'public' ORDER BY tablename");
          return array_map(fn($t) => ['name' => $t->name], $tables);
        `
        break
      case 'sqlsrv':
        phpCode = `
          $tables = DB::select("SELECT TABLE_NAME as name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME");
          return array_map(fn($t) => ['name' => $t->name], $tables);
        `
        break
      default: // mysql
        phpCode = `
          $tables = DB::select("SHOW TABLES");
          return array_map(function($t) {
            $arr = (array)$t;
            return ['name' => reset($arr)];
          }, $tables);
        `
    }

    const result = (await this.executePHP(projectPath, phpCode, sshSettings)) as TableInfo[]
    return result
  }

  /**
   * Get columns for a specific table
   */
  async getTableColumns(projectPath: string, table: string, sshSettings?: SshSettings): Promise<ColumnInfo[]> {
    const connectionInfo = await this.getConnectionInfo(projectPath, sshSettings)
    const escapedTable = table.replace(/[^a-zA-Z0-9_]/g, '')

    let phpCode: string

    switch (connectionInfo.driver) {
      case 'sqlite':
        phpCode = `
          $columns = DB::select("PRAGMA table_info(${escapedTable})");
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
          $columns = DB::select("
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
          $columns = DB::select("SHOW COLUMNS FROM \`${escapedTable}\`");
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
   * Get paginated data from a table
   */
  async getTableData(
    projectPath: string,
    table: string,
    options: QueryOptions,
    sshSettings?: SshSettings
  ): Promise<DbQueryResult> {
    const { page = 1, orderBy = '', orderDir = 'asc', filters = [] } = options
    // Enforce max rows limit to prevent loading huge datasets
    const perPage = Math.min(options.perPage || 25, this.MAX_ROWS_PER_PAGE)

    const escapedTable = table.replace(/[^a-zA-Z0-9_]/g, '')
    const escapedOrderBy = orderBy.replace(/[^a-zA-Z0-9_]/g, '')
    const escapedOrderDir = orderDir === 'desc' ? 'desc' : 'asc'
    const offset = (page - 1) * perPage

    // Build filter conditions
    let filterCode = ''
    if (filters.length > 0) {
      const conditions = filters
        .map((f) => {
          const col = f.column.replace(/[^a-zA-Z0-9_]/g, '')
          const val = f.value?.replace(/'/g, "\\'") || ''

          switch (f.operator) {
            case 'is null':
              return `->whereNull('${col}')`
            case 'is not null':
              return `->whereNotNull('${col}')`
            case 'like':
              return `->where('${col}', 'like', '%${val}%')`
            default:
              return `->where('${col}', '${f.operator}', '${val}')`
          }
        })
        .join('')
      filterCode = conditions
    }

    // Build orderBy clause (only if column specified)
    const orderByCode = escapedOrderBy ? `->orderBy('${escapedOrderBy}', '${escapedOrderDir}')` : ''

    const phpCode = `
      $startTime = microtime(true);
      $query = DB::table('${escapedTable}')${filterCode};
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
  async executeRawSql(projectPath: string, sql: string, sshSettings?: SshSettings): Promise<DbQueryResult> {
    // Escape the SQL for PHP string
    const escapedSql = sql.replace(/\\/g, '\\\\').replace(/'/g, "\\'")

    const phpCode = `
      $startTime = microtime(true);
      $sql = '${escapedSql}';
      $isSelect = preg_match('/^\\s*(SELECT|SHOW|DESCRIBE|EXPLAIN|PRAGMA)/i', $sql);

      if ($isSelect) {
        $rows = DB::select($sql);
        $rows = array_map(fn($r) => (array)$r, $rows);
        $columns = array_keys($rows[0] ?? []);
        $total = count($rows);
      } else {
        $affected = DB::statement($sql);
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
    sshSettings?: SshSettings
  ): Promise<ActivityTimelineResult> {
    const { hoursBack = 1, limit = 100 } = options

    const connectionInfo = await this.getConnectionInfo(projectPath, sshSettings)

    // Build driver-specific table listing query
    let getTablesCode: string
    switch (connectionInfo.driver) {
      case 'sqlite':
        getTablesCode = `
          $tableResults = DB::select("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
          $tableNames = array_map(fn($t) => $t->name, $tableResults);
        `
        break
      case 'pgsql':
        getTablesCode = `
          $tableResults = DB::select("SELECT tablename as name FROM pg_catalog.pg_tables WHERE schemaname = 'public' ORDER BY tablename");
          $tableNames = array_map(fn($t) => $t->name, $tableResults);
        `
        break
      default: // mysql
        getTablesCode = `
          $tableResults = DB::select("SHOW TABLES");
          $tableNames = array_map(function($t) {
            $arr = (array)$t;
            return reset($arr);
          }, $tableResults);
        `
    }

    const phpCode = `
      $startTime = microtime(true);
      $hoursBack = ${hoursBack};
      $limit = ${limit};
      $cutoff = now()->subHours($hoursBack);
      $activities = collect();

      // Get all tables
      ${getTablesCode}

      // System tables to skip
      $skipTables = ['migrations', 'failed_jobs', 'password_resets', 'password_reset_tokens', 'personal_access_tokens', 'cache', 'cache_locks', 'jobs', 'job_batches', 'sessions', 'telescope_entries', 'telescope_entries_tags', 'telescope_monitoring'];

      foreach ($tableNames as $table) {
        // Skip system tables
        if (in_array($table, $skipTables)) {
          continue;
        }

        // Check if table has timestamp columns
        try {
          $columns = Schema::getColumnListing($table);
        } catch (\\Exception $e) {
          continue;
        }

        $hasCreatedAt = in_array('created_at', $columns);
        $hasUpdatedAt = in_array('updated_at', $columns);

        if (!$hasCreatedAt && !$hasUpdatedAt) continue;

        // Try to detect primary key - default to 'id'
        $primaryKey = 'id';
        if (!in_array('id', $columns)) {
          // Use first column as fallback
          $primaryKey = $columns[0] ?? 'id';
        }

        // Fetch created records
        if ($hasCreatedAt) {
          try {
            $created = DB::table($table)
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
            $updated = DB::table($table)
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
            $updated = DB::table($table)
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

    const result = (await this.executePHP(projectPath, phpCode, sshSettings)) as ActivityTimelineResult
    return result
  }
}

// Export singleton instance
export const databaseService = new DatabaseService()
