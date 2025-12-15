import { spawn } from 'child_process'
import {
  validateProjectPath,
  validatePhpClassName,
  sanitizeProjectPath,
  sanitizeClassName
} from '../../shared/validation'
import type {
  ClassInfo,
  MethodInfo,
  FunctionInfo,
  FacadeInfo,
  ModelPropertyInfo
} from '../../shared/types'
import { logger } from './LoggerService'

// Re-export types for backwards compatibility
export type {
  ClassInfo,
  MethodInfo,
  FunctionInfo,
  FacadeInfo,
  ModelPropertyInfo
} from '../../shared/types'

export class AutocompleteService {
  private classCache: Map<string, ClassInfo[]> = new Map()
  private methodCache: Map<string, MethodInfo[]> = new Map()
  private functionCache: Map<string, FunctionInfo[]> = new Map()
  private facadeCache: Map<string, FacadeInfo[]> = new Map()
  private eloquentMethodsCache: Map<string, MethodInfo[]> = new Map()
  private modelPropertiesCache: Map<string, ModelPropertyInfo[]> = new Map()

  async getProjectClasses(projectPath: string): Promise<ClassInfo[]> {
    // Validate project path to prevent injection
    validateProjectPath(projectPath)

    // Check cache first
    if (this.classCache.has(projectPath)) {
      return this.classCache.get(projectPath)!
    }

    // Sanitize paths for use in PHP strings
    const sanitizedPath = sanitizeProjectPath(projectPath)

    // Use chr(92) for backslash to avoid escaping issues
    // Note: No <?php tag when using php -r
    const phpScript = `
      $classmap = @include '${sanitizedPath}/vendor/composer/autoload_classmap.php';
      if (!is_array($classmap)) {
        echo json_encode([]);
        exit;
      }

      $vendorPath = realpath('${sanitizedPath}/vendor');
      $result = [];
      $backslash = chr(92);

      foreach ($classmap as $class => $file) {
        $realFile = realpath($file);
        $isVendor = $realFile && strpos($realFile, $vendorPath) === 0;
        $parts = explode($backslash, $class);
        $shortName = end($parts);
        $namespace = implode($backslash, array_slice($parts, 0, -1));

        $result[] = [
          'name' => $class,
          'shortName' => $shortName,
          'namespace' => $namespace,
          'filePath' => $file,
          'isVendor' => $isVendor
        ];
      }

      echo json_encode($result);
    `

    try {
      const output = await this.executePhp(projectPath, phpScript)
      const classes: ClassInfo[] = JSON.parse(output)

      // Sort: project classes first, then by name
      classes.sort((a, b) => {
        if (a.isVendor !== b.isVendor) {
          return a.isVendor ? 1 : -1
        }
        return a.shortName.localeCompare(b.shortName)
      })

      this.classCache.set(projectPath, classes)
      return classes
    } catch (error) {
      logger.error('Failed to get project classes:', error)
      return []
    }
  }

  async getClassMethods(className: string, projectPath: string): Promise<MethodInfo[]> {
    // Validate inputs to prevent injection
    validateProjectPath(projectPath)
    validatePhpClassName(className)

    const cacheKey = `${projectPath}:${className}`

    if (this.methodCache.has(cacheKey)) {
      return this.methodCache.get(cacheKey)!
    }

    // Sanitize for use in PHP strings
    const sanitizedPath = sanitizeProjectPath(projectPath)
    const sanitizedClass = sanitizeClassName(className)

    // Note: No <?php tag when using php -r
    const phpScript = `
      require_once '${sanitizedPath}/vendor/autoload.php';

      try {
        $reflection = new ReflectionClass('${sanitizedClass}');
        $methods = [];

        foreach ($reflection->getMethods(ReflectionMethod::IS_PUBLIC) as $method) {
          $params = [];
          foreach ($method->getParameters() as $param) {
            $type = $param->getType();
            $typeName = null;
            if ($type instanceof ReflectionNamedType) {
              $typeName = $type->getName();
            } elseif ($type instanceof ReflectionUnionType) {
              $typeName = implode('|', array_map(fn($t) => $t->getName(), $type->getTypes()));
            }

            $params[] = [
              'name' => $param->getName(),
              'type' => $typeName,
              'hasDefault' => $param->isDefaultValueAvailable()
            ];
          }

          $returnType = $method->getReturnType();
          $returnTypeName = null;
          if ($returnType instanceof ReflectionNamedType) {
            $returnTypeName = $returnType->getName();
          }

          $methods[] = [
            'name' => $method->getName(),
            'parameters' => $params,
            'returnType' => $returnTypeName,
            'visibility' => 'public',
            'isStatic' => $method->isStatic()
          ];
        }

        echo json_encode($methods);
      } catch (Exception $e) {
        echo json_encode([]);
      }
    `

    try {
      const output = await this.executePhp(projectPath, phpScript)
      const methods: MethodInfo[] = JSON.parse(output)

      // Sort by name
      methods.sort((a, b) => a.name.localeCompare(b.name))

      this.methodCache.set(cacheKey, methods)
      return methods
    } catch (error) {
      logger.error('Failed to get class methods:', error)
      return []
    }
  }

  private executePhp(cwd: string, script: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const proc = spawn('php', ['-r', script], { cwd })
      let stdout = ''
      let stderr = ''

      proc.stdout.on('data', (data) => {
        stdout += data.toString()
      })

      proc.stderr.on('data', (data) => {
        stderr += data.toString()
      })

      proc.on('close', (code) => {
        if (code === 0) {
          resolve(stdout)
        } else {
          reject(new Error(stderr || `PHP exited with code ${code}`))
        }
      })

      proc.on('error', reject)
    })
  }

  async getProjectFunctions(projectPath: string): Promise<FunctionInfo[]> {
    // Validate project path to prevent injection
    validateProjectPath(projectPath)

    // Check cache first
    if (this.functionCache.has(projectPath)) {
      return this.functionCache.get(projectPath)!
    }

    // Sanitize for use in PHP strings
    const sanitizedPath = sanitizeProjectPath(projectPath)

    // This PHP script boots Laravel and gets all defined functions
    // including user-defined helpers from app/helpers.php or similar
    const phpScript = `
      require_once '${sanitizedPath}/vendor/autoload.php';

      // Boot Laravel to load all helpers
      $app = require_once '${sanitizedPath}/bootstrap/app.php';
      $kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);
      $kernel->bootstrap();

      $result = [];
      $definedFunctions = get_defined_functions();

      // Get user-defined functions (includes Laravel helpers loaded via composer)
      foreach ($definedFunctions['user'] as $funcName) {
        try {
          $reflection = new ReflectionFunction($funcName);

          // Skip closures and anonymous functions
          if ($reflection->isClosure()) continue;

          $params = [];
          foreach ($reflection->getParameters() as $param) {
            $type = $param->getType();
            $typeName = null;
            if ($type instanceof ReflectionNamedType) {
              $typeName = $type->getName();
            }

            $params[] = [
              'name' => $param->getName(),
              'type' => $typeName,
              'hasDefault' => $param->isDefaultValueAvailable()
            ];
          }

          $returnType = $reflection->getReturnType();
          $returnTypeName = null;
          if ($returnType instanceof ReflectionNamedType) {
            $returnTypeName = $returnType->getName();
          }

          // Check if it's a user file (not in vendor)
          $fileName = $reflection->getFileName();
          $isUserDefined = $fileName && strpos($fileName, '/vendor/') === false;

          $result[] = [
            'name' => $funcName,
            'parameters' => $params,
            'returnType' => $returnTypeName,
            'isUserDefined' => $isUserDefined
          ];
        } catch (Exception $e) {
          // Skip functions that can't be reflected
        }
      }

      echo json_encode($result);
    `

    try {
      const output = await this.executePhp(projectPath, phpScript)
      const functions: FunctionInfo[] = JSON.parse(output)

      // Sort: user-defined first, then by name
      functions.sort((a, b) => {
        if (a.isUserDefined !== b.isUserDefined) {
          return a.isUserDefined ? -1 : 1
        }
        return a.name.localeCompare(b.name)
      })

      this.functionCache.set(projectPath, functions)
      return functions
    } catch (error) {
      logger.error('Failed to get project functions:', error)
      return []
    }
  }

  async getProjectFacades(projectPath: string): Promise<FacadeInfo[]> {
    // Validate project path to prevent injection
    validateProjectPath(projectPath)

    // Check cache first
    if (this.facadeCache.has(projectPath)) {
      return this.facadeCache.get(projectPath)!
    }

    // Sanitize for use in PHP strings
    const sanitizedPath = sanitizeProjectPath(projectPath)

    // This PHP script finds all Facade classes in the project
    const phpScript = `
      require_once '${sanitizedPath}/vendor/autoload.php';

      // Boot Laravel
      $app = require_once '${sanitizedPath}/bootstrap/app.php';
      $kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);
      $kernel->bootstrap();

      $result = [];
      $backslash = chr(92);

      // Explicitly load common facade classes so they appear in get_declared_classes()
      $facadeClasses = [
        'Illuminate\\Support\\Facades\\App',
        'Illuminate\\Support\\Facades\\Artisan',
        'Illuminate\\Support\\Facades\\Auth',
        'Illuminate\\Support\\Facades\\Blade',
        'Illuminate\\Support\\Facades\\Broadcast',
        'Illuminate\\Support\\Facades\\Bus',
        'Illuminate\\Support\\Facades\\Cache',
        'Illuminate\\Support\\Facades\\Config',
        'Illuminate\\Support\\Facades\\Cookie',
        'Illuminate\\Support\\Facades\\Crypt',
        'Illuminate\\Support\\Facades\\DB',
        'Illuminate\\Support\\Facades\\Event',
        'Illuminate\\Support\\Facades\\File',
        'Illuminate\\Support\\Facades\\Gate',
        'Illuminate\\Support\\Facades\\Hash',
        'Illuminate\\Support\\Facades\\Http',
        'Illuminate\\Support\\Facades\\Lang',
        'Illuminate\\Support\\Facades\\Log',
        'Illuminate\\Support\\Facades\\Mail',
        'Illuminate\\Support\\Facades\\Notification',
        'Illuminate\\Support\\Facades\\Password',
        'Illuminate\\Support\\Facades\\Queue',
        'Illuminate\\Support\\Facades\\RateLimiter',
        'Illuminate\\Support\\Facades\\Redirect',
        'Illuminate\\Support\\Facades\\Redis',
        'Illuminate\\Support\\Facades\\Request',
        'Illuminate\\Support\\Facades\\Response',
        'Illuminate\\Support\\Facades\\Route',
        'Illuminate\\Support\\Facades\\Schema',
        'Illuminate\\Support\\Facades\\Session',
        'Illuminate\\Support\\Facades\\Storage',
        'Illuminate\\Support\\Facades\\URL',
        'Illuminate\\Support\\Facades\\Validator',
        'Illuminate\\Support\\Facades\\View',
      ];

      // Touch each facade class to ensure it's loaded
      foreach ($facadeClasses as $facadeClass) {
        if (class_exists($facadeClass)) {
          // Just checking existence loads the class
        }
      }

      // Known facade to accessor class mappings (Laravel doesn't always resolve these in console)
      $knownFacades = [
        'Illuminate\\Support\\Facades\\App' => 'Illuminate\\Foundation\\Application',
        'Illuminate\\Support\\Facades\\Artisan' => 'Illuminate\\Contracts\\Console\\Kernel',
        'Illuminate\\Support\\Facades\\Auth' => 'Illuminate\\Auth\\AuthManager',
        'Illuminate\\Support\\Facades\\Blade' => 'Illuminate\\View\\Compilers\\BladeCompiler',
        'Illuminate\\Support\\Facades\\Broadcast' => 'Illuminate\\Contracts\\Broadcasting\\Factory',
        'Illuminate\\Support\\Facades\\Bus' => 'Illuminate\\Bus\\Dispatcher',
        'Illuminate\\Support\\Facades\\Cache' => 'Illuminate\\Cache\\CacheManager',
        'Illuminate\\Support\\Facades\\Config' => 'Illuminate\\Config\\Repository',
        'Illuminate\\Support\\Facades\\Cookie' => 'Illuminate\\Cookie\\CookieJar',
        'Illuminate\\Support\\Facades\\Crypt' => 'Illuminate\\Encryption\\Encrypter',
        'Illuminate\\Support\\Facades\\DB' => 'Illuminate\\Database\\Connection',
        'Illuminate\\Support\\Facades\\Event' => 'Illuminate\\Events\\Dispatcher',
        'Illuminate\\Support\\Facades\\File' => 'Illuminate\\Filesystem\\Filesystem',
        'Illuminate\\Support\\Facades\\Gate' => 'Illuminate\\Contracts\\Auth\\Access\\Gate',
        'Illuminate\\Support\\Facades\\Hash' => 'Illuminate\\Hashing\\HashManager',
        'Illuminate\\Support\\Facades\\Http' => 'Illuminate\\Http\\Client\\Factory',
        'Illuminate\\Support\\Facades\\Lang' => 'Illuminate\\Translation\\Translator',
        'Illuminate\\Support\\Facades\\Log' => 'Illuminate\\Log\\LogManager',
        'Illuminate\\Support\\Facades\\Mail' => 'Illuminate\\Mail\\Mailer',
        'Illuminate\\Support\\Facades\\Notification' => 'Illuminate\\Notifications\\ChannelManager',
        'Illuminate\\Support\\Facades\\Password' => 'Illuminate\\Auth\\Passwords\\PasswordBrokerManager',
        'Illuminate\\Support\\Facades\\Queue' => 'Illuminate\\Queue\\QueueManager',
        'Illuminate\\Support\\Facades\\RateLimiter' => 'Illuminate\\Cache\\RateLimiter',
        'Illuminate\\Support\\Facades\\Redirect' => 'Illuminate\\Routing\\Redirector',
        'Illuminate\\Support\\Facades\\Redis' => 'Illuminate\\Redis\\RedisManager',
        'Illuminate\\Support\\Facades\\Request' => 'Illuminate\\Http\\Request',
        'Illuminate\\Support\\Facades\\Response' => 'Illuminate\\Contracts\\Routing\\ResponseFactory',
        'Illuminate\\Support\\Facades\\Route' => 'Illuminate\\Routing\\Router',
        'Illuminate\\Support\\Facades\\Schema' => 'Illuminate\\Database\\Schema\\Builder',
        'Illuminate\\Support\\Facades\\Session' => 'Illuminate\\Session\\SessionManager',
        'Illuminate\\Support\\Facades\\Storage' => 'Illuminate\\Filesystem\\FilesystemManager',
        'Illuminate\\Support\\Facades\\URL' => 'Illuminate\\Routing\\UrlGenerator',
        'Illuminate\\Support\\Facades\\Validator' => 'Illuminate\\Validation\\Factory',
        'Illuminate\\Support\\Facades\\View' => 'Illuminate\\View\\Factory',
      ];

      // Get all declared classes
      foreach (get_declared_classes() as $class) {
        try {
          $reflection = new ReflectionClass($class);

          // Check if it extends Facade
          if ($reflection->isSubclassOf('Illuminate\\Support\\Facades\\Facade')) {
            $parts = explode($backslash, $class);
            $shortName = end($parts);

            // Try to get the accessor class
            $accessorClass = null;

            // First check our known mappings
            if (isset($knownFacades[$class])) {
              $accessorClass = $knownFacades[$class];
            } else {
              // Try dynamic resolution
              try {
                if (method_exists($class, 'getFacadeAccessor')) {
                  $method = $reflection->getMethod('getFacadeAccessor');
                  $method->setAccessible(true);
                  $accessor = $method->invoke(null);
                  if (is_string($accessor)) {
                    try {
                      $resolved = app($accessor);
                      if (is_object($resolved)) {
                        $accessorClass = get_class($resolved);
                      }
                    } catch (Exception $e) {
                      // Keep accessor as string if it looks like a class name
                      if (class_exists($accessor)) {
                        $accessorClass = $accessor;
                      }
                    }
                  }
                }
              } catch (Exception $e) {}
            }

            $result[] = [
              'name' => $shortName,
              'fullName' => $class,
              'accessorClass' => $accessorClass
            ];
          }
        } catch (Exception $e) {
          // Skip classes that can't be reflected
        }
      }

      // Also add common helper classes that aren't facades
      $helperClasses = [
        'Illuminate\\Support\\Str',
        'Illuminate\\Support\\Arr',
        'Illuminate\\Support\\Collection',
        'Carbon\\Carbon',
      ];

      foreach ($helperClasses as $class) {
        if (class_exists($class)) {
          $parts = explode($backslash, $class);
          $shortName = end($parts);
          $result[] = [
            'name' => $shortName,
            'fullName' => $class,
            'accessorClass' => $class
          ];
        }
      }

      echo json_encode($result);
    `

    try {
      const output = await this.executePhp(projectPath, phpScript)
      const facades: FacadeInfo[] = JSON.parse(output)

      // Sort: prioritize facades with accessor classes, then by name
      facades.sort((a, b) => {
        // Facades with accessor classes come first
        if (a.accessorClass && !b.accessorClass) return -1
        if (!a.accessorClass && b.accessorClass) return 1
        return a.name.localeCompare(b.name)
      })

      // Remove duplicates (by short name), keeping the first one (which has accessor if available)
      const seen = new Set<string>()
      const uniqueFacades = facades.filter((f) => {
        if (seen.has(f.name)) return false
        seen.add(f.name)
        return true
      })

      logger.debug(
        'Loaded facades:',
        uniqueFacades.map((f) => `${f.name} -> ${f.accessorClass}`).join(', ')
      )

      this.facadeCache.set(projectPath, uniqueFacades)
      return uniqueFacades
    } catch (error) {
      logger.error('Failed to get project facades:', error)
      return []
    }
  }

  async getEloquentMethods(projectPath: string): Promise<MethodInfo[]> {
    // Validate project path to prevent injection
    validateProjectPath(projectPath)

    // Check cache first
    if (this.eloquentMethodsCache.has(projectPath)) {
      return this.eloquentMethodsCache.get(projectPath)!
    }

    // Sanitize for use in PHP strings
    const sanitizedPath = sanitizeProjectPath(projectPath)

    // Get all public methods from Eloquent Builder, Query Builder, and Model
    // These are the methods that can be called statically on Eloquent models via __callStatic
    const phpScript = `
      require_once '${sanitizedPath}/vendor/autoload.php';

      $result = [];
      $seen = [];

      // Classes to extract methods from
      $classes = [
        'Illuminate\\Database\\Eloquent\\Builder',
        'Illuminate\\Database\\Query\\Builder',
        'Illuminate\\Database\\Eloquent\\Model',
        'Illuminate\\Database\\Eloquent\\SoftDeletes',
      ];

      foreach ($classes as $className) {
        if (!class_exists($className) && !trait_exists($className)) continue;

        try {
          $reflection = new ReflectionClass($className);
          $methods = $reflection->getMethods(ReflectionMethod::IS_PUBLIC);

          foreach ($methods as $method) {
            // Skip magic methods and already seen methods
            $name = $method->getName();
            if (strpos($name, '__') === 0) continue;
            if (isset($seen[$name])) continue;
            $seen[$name] = true;

            // Skip methods that start with "get" followed by uppercase (getters)
            // but keep useful ones like "getQuery", "get"
            if (preg_match('/^get[A-Z]/', $name) && $name !== 'get') continue;

            // Skip internal/protected-like named methods
            if (preg_match('/^(set|boot|init|fire|dispatch|observe)/', $name)) continue;

            $params = [];
            foreach ($method->getParameters() as $param) {
              $type = $param->getType();
              $typeName = null;
              if ($type instanceof ReflectionNamedType) {
                $typeName = $type->getName();
              } elseif ($type instanceof ReflectionUnionType) {
                $typeName = implode('|', array_map(fn($t) => $t->getName(), $type->getTypes()));
              }

              $params[] = [
                'name' => $param->getName(),
                'type' => $typeName,
                'hasDefault' => $param->isDefaultValueAvailable()
              ];
            }

            $returnType = $method->getReturnType();
            $returnTypeName = null;
            if ($returnType instanceof ReflectionNamedType) {
              $returnTypeName = $returnType->getName();
            }

            $result[] = [
              'name' => $name,
              'parameters' => $params,
              'returnType' => $returnTypeName,
              'visibility' => 'public',
              'isStatic' => true
            ];
          }
        } catch (Exception $e) {
          // Skip classes that can't be reflected
        }
      }

      // Sort by name
      usort($result, fn($a, $b) => strcmp($a['name'], $b['name']));

      echo json_encode($result);
    `

    try {
      const output = await this.executePhp(projectPath, phpScript)
      const methods: MethodInfo[] = JSON.parse(output)

      this.eloquentMethodsCache.set(projectPath, methods)
      return methods
    } catch (error) {
      logger.error('Failed to get Eloquent methods:', error)
      return []
    }
  }

  async getModelProperties(modelClass: string, projectPath: string): Promise<ModelPropertyInfo[]> {
    // Validate inputs to prevent injection
    validateProjectPath(projectPath)
    validatePhpClassName(modelClass)

    const cacheKey = `${projectPath}:${modelClass}`

    if (this.modelPropertiesCache.has(cacheKey)) {
      return this.modelPropertiesCache.get(cacheKey)!
    }

    // Sanitize for use in PHP strings
    const sanitizedPath = sanitizeProjectPath(projectPath)
    const sanitizedClass = sanitizeClassName(modelClass)

    // Get model attributes from $fillable, $casts, database columns, and relationships
    const phpScript = `
      require_once '${sanitizedPath}/vendor/autoload.php';

      // Boot Laravel
      $app = require_once '${sanitizedPath}/bootstrap/app.php';
      $kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);
      $kernel->bootstrap();

      $result = [];
      $modelClass = '${sanitizedClass}';

      try {
        if (!class_exists($modelClass)) {
          echo json_encode([]);
          exit;
        }

        $reflection = new ReflectionClass($modelClass);

        // Check if it's an Eloquent model
        if (!$reflection->isSubclassOf('Illuminate\\Database\\Eloquent\\Model')) {
          echo json_encode([]);
          exit;
        }

        $model = new $modelClass();
        $seen = [];

        // Get $fillable attributes
        if (property_exists($model, 'fillable')) {
          $fillable = $reflection->getProperty('fillable');
          $fillable->setAccessible(true);
          foreach ($fillable->getValue($model) as $attr) {
            if (!isset($seen[$attr])) {
              $result[] = ['name' => $attr, 'type' => 'attribute', 'dataType' => 'mixed'];
              $seen[$attr] = true;
            }
          }
        }

        // Get $casts attributes with their types
        if (property_exists($model, 'casts')) {
          $casts = $reflection->getProperty('casts');
          $casts->setAccessible(true);
          foreach ($casts->getValue($model) as $attr => $castType) {
            if (!isset($seen[$attr])) {
              $result[] = ['name' => $attr, 'type' => 'attribute', 'dataType' => $castType];
              $seen[$attr] = true;
            }
          }
        }

        // Get $appends (accessors that are always appended)
        if (property_exists($model, 'appends')) {
          $appends = $reflection->getProperty('appends');
          $appends->setAccessible(true);
          foreach ($appends->getValue($model) as $attr) {
            if (!isset($seen[$attr])) {
              $result[] = ['name' => $attr, 'type' => 'accessor'];
              $seen[$attr] = true;
            }
          }
        }

        // Get database columns if possible
        try {
          $table = $model->getTable();
          $connection = $model->getConnection();
          $columns = $connection->getSchemaBuilder()->getColumnListing($table);
          foreach ($columns as $column) {
            if (!isset($seen[$column])) {
              $result[] = ['name' => $column, 'type' => 'attribute', 'dataType' => 'mixed'];
              $seen[$column] = true;
            }
          }
        } catch (Exception $e) {
          // Database might not be available
        }

        // Get relationship methods
        $relationshipTypes = [
          'hasOne', 'hasMany', 'belongsTo', 'belongsToMany',
          'hasOneThrough', 'hasManyThrough', 'morphOne', 'morphMany',
          'morphTo', 'morphToMany', 'morphedByMany'
        ];

        foreach ($reflection->getMethods(ReflectionMethod::IS_PUBLIC) as $method) {
          // Skip magic methods and inherited methods from base Model
          if (strpos($method->getName(), '__') === 0) continue;
          if ($method->getDeclaringClass()->getName() !== $modelClass) continue;
          if ($method->getNumberOfRequiredParameters() > 0) continue;

          $methodName = $method->getName();

          // Check if method body contains relationship calls
          $fileName = $method->getFileName();
          $startLine = $method->getStartLine();
          $endLine = $method->getEndLine();

          if ($fileName && $startLine && $endLine) {
            $source = implode('', array_slice(file($fileName), $startLine - 1, $endLine - $startLine + 1));

            foreach ($relationshipTypes as $relType) {
              if (preg_match('/->\\s*' . $relType . '\\s*\\(/', $source)) {
                // Extract related model if possible
                $relatedModel = null;
                if (preg_match('/' . $relType . '\\s*\\(\\s*([A-Za-z0-9_\\\\\\\\]+)::class/', $source, $matches)) {
                  $relatedModel = $matches[1];
                }

                $result[] = [
                  'name' => $methodName,
                  'type' => 'relationship',
                  'relationshipType' => $relType,
                  'relatedModel' => $relatedModel
                ];
                break;
              }
            }
          }
        }

        // Get accessor methods (get*Attribute) - old style
        foreach ($reflection->getMethods(ReflectionMethod::IS_PUBLIC) as $method) {
          $name = $method->getName();
          if (preg_match('/^get(.+)Attribute$/', $name, $matches)) {
            $attrName = lcfirst($matches[1]);
            // Convert camelCase to snake_case
            $snakeName = strtolower(preg_replace('/([a-z])([A-Z])/', '$1_$2', $attrName));
            if (!isset($seen[$snakeName])) {
              $result[] = ['name' => $snakeName, 'type' => 'accessor'];
              $seen[$snakeName] = true;
            }
          }
        }

        // Get new-style Laravel 9+ accessors (methods returning Attribute)
        foreach ($reflection->getMethods(ReflectionMethod::IS_PROTECTED | ReflectionMethod::IS_PUBLIC) as $method) {
          // Skip magic methods and inherited methods
          if (strpos($method->getName(), '__') === 0) continue;
          if ($method->getDeclaringClass()->getName() !== $modelClass) continue;

          $returnType = $method->getReturnType();
          if ($returnType instanceof ReflectionNamedType) {
            $typeName = $returnType->getName();
            // Check if return type is Illuminate\\Database\\Eloquent\\Casts\\Attribute
            if ($typeName === 'Illuminate\\Database\\Eloquent\\Casts\\Attribute' || $typeName === 'Attribute') {
              $methodName = $method->getName();
              // Convert camelCase method name to snake_case attribute name
              $snakeName = strtolower(preg_replace('/([a-z])([A-Z])/', '$1_$2', $methodName));
              if (!isset($seen[$snakeName])) {
                $result[] = ['name' => $snakeName, 'type' => 'accessor'];
                $seen[$snakeName] = true;
              }
            }
          }
        }

        echo json_encode($result);
      } catch (Exception $e) {
        echo json_encode([]);
      }
    `

    try {
      const output = await this.executePhp(projectPath, phpScript)
      const properties: ModelPropertyInfo[] = JSON.parse(output)

      // Sort: attributes first, then relationships, then accessors
      properties.sort((a, b) => {
        const typeOrder = { attribute: 0, relationship: 1, accessor: 2 }
        if (typeOrder[a.type] !== typeOrder[b.type]) {
          return typeOrder[a.type] - typeOrder[b.type]
        }
        return a.name.localeCompare(b.name)
      })

      this.modelPropertiesCache.set(cacheKey, properties)
      return properties
    } catch (error) {
      logger.error('Failed to get model properties:', error)
      return []
    }
  }

  clearCache(projectPath?: string): void {
    if (projectPath) {
      this.classCache.delete(projectPath)
      this.functionCache.delete(projectPath)
      this.facadeCache.delete(projectPath)
      this.eloquentMethodsCache.delete(projectPath)
      // Clear all method caches for this project
      for (const key of this.methodCache.keys()) {
        if (key.startsWith(projectPath)) {
          this.methodCache.delete(key)
        }
      }
      // Clear model properties caches for this project
      for (const key of this.modelPropertiesCache.keys()) {
        if (key.startsWith(projectPath)) {
          this.modelPropertiesCache.delete(key)
        }
      }
    } else {
      this.classCache.clear()
      this.methodCache.clear()
      this.functionCache.clear()
      this.facadeCache.clear()
      this.eloquentMethodsCache.clear()
      this.modelPropertiesCache.clear()
    }
  }
}
