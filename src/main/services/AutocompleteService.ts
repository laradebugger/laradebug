import { spawn } from 'child_process'
import { readFile } from 'fs/promises'
import { join } from 'path'
import {
  validateProjectPath,
  validatePhpClassName,
  sanitizeProjectPath,
  sanitizeClassName
} from '../../shared/validation'
import type {
  ClassInfo,
  ClassMembers,
  MethodInfo,
  FunctionInfo,
  FacadeInfo,
  ModelPropertyInfo
} from '../../shared/types'
import { logger } from './LoggerService'
import { resolvePhpPath } from '../utils/phpResolver'
import { envNames } from '../utils/envNames'
import { mergeClassMembers, type RawClassMembers } from '../utils/phpDocMethods'

// Re-export types for backwards compatibility
export type {
  ClassInfo,
  MethodInfo,
  FunctionInfo,
  FacadeInfo,
  ModelPropertyInfo
} from '../../shared/types'

// Cache TTL: 5 minutes (functions, facades, Eloquent: booting Laravel is slow, they rarely change)
const CACHE_TTL_MS = 5 * 60 * 1000
// The class list and a class's methods: a class created or edited while the app is open
const FRESH_TTL_MS = 30 * 1000
// Config keys, route names, .env names, tables: they boot the app
const KEYS_TTL_MS = 60 * 1000
export type StringKeyKind = 'config' | 'route' | 'env' | 'table'
const STRING_KEY_KINDS: StringKeyKind[] = ['config', 'route', 'env', 'table']

interface CacheEntry<T> {
  data: T
  timestamp: number
}

export class AutocompleteService {
  private classCache: Map<string, CacheEntry<ClassInfo[]>> = new Map()
  private methodCache: Map<string, CacheEntry<ClassMembers>> = new Map()
  private functionCache: Map<string, CacheEntry<FunctionInfo[]>> = new Map()
  private facadeCache: Map<string, CacheEntry<FacadeInfo[]>> = new Map()
  private modelPropertiesCache: Map<string, CacheEntry<ModelPropertyInfo[]>> = new Map()
  private keysCache: Map<string, CacheEntry<string[]>> = new Map()

  /**
   * Check if a cache entry is still valid (not expired)
   */
  private isCacheValid<T>(
    entry: CacheEntry<T> | undefined,
    ttl = CACHE_TTL_MS
  ): entry is CacheEntry<T> {
    if (!entry) return false
    return Date.now() - entry.timestamp < ttl
  }

  async getProjectClasses(projectPath: string): Promise<ClassInfo[]> {
    // Validate project path to prevent injection
    validateProjectPath(projectPath)

    // Check cache first (with TTL)
    const cached = this.classCache.get(projectPath)
    if (this.isCacheValid(cached, FRESH_TTL_MS)) {
      return cached.data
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

      // The project's own PSR-4 folders (App\\ => app/): the classmap only has a class once
      // composer dump-autoload ran after it was created. Vendor folders stay classmap-only.
      $psr4 = @include '${sanitizedPath}/vendor/composer/autoload_psr4.php';
      $seen = array_flip(array_keys($classmap));
      $added = 0;
      if (is_array($psr4)) {
        foreach ($psr4 as $prefix => $dirs) {
          foreach ((array) $dirs as $dir) {
            $root = realpath($dir);
            if (!$root || !is_dir($root) || strpos($root, $vendorPath) === 0) continue;
            $files = new RecursiveIteratorIterator(
              new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS)
            );
            foreach ($files as $file) {
              if ($added >= 5000) break 3;
              if ($file->getExtension() !== 'php') continue;
              $relative = substr($file->getPathname(), strlen($root) + 1, -4);
              // only paths that are class names (no blade views, no kebab-case files)
              if (!preg_match('#^[A-Za-z_][A-Za-z0-9_]*(/[A-Za-z_][A-Za-z0-9_]*)*$#', $relative)) continue;
              $class = $prefix . str_replace('/', $backslash, $relative);
              if (isset($seen[$class])) continue;
              $seen[$class] = true;
              $added++;
              $parts = explode($backslash, $class);
              $result[] = [
                'name' => $class,
                'shortName' => end($parts),
                'namespace' => implode($backslash, array_slice($parts, 0, -1)),
                'filePath' => $file->getPathname(),
                'isVendor' => false
              ];
            }
          }
        }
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

      this.classCache.set(projectPath, { data: classes, timestamp: Date.now() })
      return classes
    } catch (error) {
      logger.error('Failed to get project classes:', error)
      return []
    }
  }

  async getClassMethods(className: string, projectPath: string): Promise<MethodInfo[]> {
    return (await this.getClassMembers(className, projectPath)).methods
  }

  /**
   * A class's members for completion: reflected public methods (a trait's method belongs to the
   * trait), the `@method` / `@property` lines of the class, its parents, its traits and its
   * `@mixin` classes (3 deep: a relation reaches the Eloquent and the query builder), return
   * types from `@return` where they say more, a model's scopes as called, constants and enum
   * cases. Cached 30 s, so an edited class shows its new members.
   */
  async getClassMembers(className: string, projectPath: string): Promise<ClassMembers> {
    // Validate inputs to prevent injection
    validateProjectPath(projectPath)
    validatePhpClassName(className)

    const cacheKey = `${projectPath}:${className}`
    const cached = this.methodCache.get(cacheKey)
    if (this.isCacheValid(cached, FRESH_TTL_MS)) {
      return cached.data
    }

    const sanitizedPath = sanitizeProjectPath(projectPath)
    const sanitizedClass = sanitizeClassName(className)

    // Note: No <?php tag when using php -r. Regexes use # and [ \t] so no backslash has to
    // survive this template string.
    const phpScript = `
      require_once '${sanitizedPath}/vendor/autoload.php';

      $out = ['methods' => [], 'scopes' => [], 'docs' => [], 'properties' => [], 'constants' => [], 'ancestors' => []];
      try {
        $reflection = new ReflectionClass('${sanitizedClass}');

        // Short names as the class's own file reads them: its use lines, then its namespace, then
        // global; @template names (TModel) are never classes
        $bs = chr(92);
        $contexts = [];
        $contextOf = function (ReflectionClass $c) use (&$contexts, $bs) {
          $name = $c->getName();
          if (isset($contexts[$name])) return $contexts[$name];
          $uses = [];
          $file = $c->getFileName();
          if ($file && is_file($file)) {
            $pattern = '#^use[ \t]+([A-Za-z0-9_' . $bs . $bs . ']+)(?:[ \t]+as[ \t]+([A-Za-z0-9_]+))?[ \t]*;#m';
            if (preg_match_all($pattern, file_get_contents($file), $found, PREG_SET_ORDER)) {
              foreach ($found as $u) {
                $full = ltrim($u[1], $bs);
                $parts = explode($bs, $full);
                $uses[isset($u[2]) && $u[2] !== '' ? $u[2] : end($parts)] = $full;
              }
            }
          }
          $templates = [];
          for ($p = $c; $p; $p = $p->getParentClass()) {
            if (preg_match_all('#@template(?:-covariant|-contravariant)?[ \t]+([A-Za-z_][A-Za-z0-9_]*)#', $p->getDocComment() ?: '', $t)) {
              foreach ($t[1] as $n) $templates[$n] = true;
            }
          }
          return $contexts[$name] = ['ns' => $c->getNamespaceName(), 'uses' => $uses, 'templates' => $templates];
        };
        $exists = function ($n) {
          return class_exists($n) || interface_exists($n) || (function_exists('enum_exists') && enum_exists($n));
        };
        $resolveName = function (string $name, ReflectionClass $c) use ($contextOf, $exists, $bs) {
          $ctx = $contextOf($c);
          $name = ltrim($name, $bs);
          $parts = explode($bs, $name);
          if (isset($ctx['uses'][$parts[0]])) {
            $parts[0] = $ctx['uses'][$parts[0]];
            return implode($bs, $parts);
          }
          if ($ctx['ns'] !== '' && $exists($ctx['ns'] . $bs . $name)) return $ctx['ns'] . $bs . $name;
          if ($exists($name)) return $name;
          return null;
        };
        $namesIn = function (string $text, ReflectionClass $c) use ($contextOf, $resolveName, $bs) {
          $ctx = $contextOf($c);
          $map = [];
          $pattern = '#(?<![A-Za-z0-9_$' . $bs . $bs . '])([A-Z][A-Za-z0-9_]*(?:' . $bs . $bs . '[A-Za-z_][A-Za-z0-9_]*)*)#';
          if (!preg_match_all($pattern, $text, $m)) return $map;
          foreach (array_unique($m[1]) as $name) {
            if (isset($ctx['templates'][$name])) continue;
            $resolved = $resolveName($name, $c);
            if ($resolved !== null) $map[$name] = $bs . $resolved;
          }
          return (object) $map;
        };
        $out['ancestors'] = array_values(array_merge(class_parents($reflection->getName()) ?: [], class_implements($reflection->getName()) ?: []));

        $typeName = function ($type) {
          if ($type instanceof ReflectionNamedType) return $type->getName();
          if ($type instanceof ReflectionUnionType) {
            return implode('|', array_map(fn($t) => $t instanceof ReflectionNamedType ? $t->getName() : '', $type->getTypes()));
          }
          return null;
        };
        $traitFilesOf = function (ReflectionClass $class) {
          $files = [];
          $traits = function_exists('class_uses_recursive') ? class_uses_recursive($class->getName()) : [];
          foreach ($traits as $trait) {
            $files[(new ReflectionClass($trait))->getFileName()] = $trait;
          }
          return $files;
        };
        $describe = function (ReflectionMethod $method, array $traitFiles) use ($typeName, $namesIn) {
          $params = [];
          foreach ($method->getParameters() as $param) {
            $params[] = [
              'name' => $param->getName(),
              'type' => $typeName($param->getType()),
              'hasDefault' => $param->isDefaultValueAvailable()
            ];
          }
          $docReturn = null;
          $doc = $method->getDocComment();
          if ($doc && preg_match('#@return[ \t]+([^\r\n]+)#', $doc, $m)) $docReturn = trim($m[1], " \t*/");
          $declaring = $traitFiles[$method->getFileName()] ?? $method->getDeclaringClass()->getName();
          return [
            'name' => $method->getName(),
            'parameters' => $params,
            'returnType' => $typeName($method->getReturnType()),
            'docReturn' => $docReturn,
            'visibility' => 'public',
            'isStatic' => $method->isStatic(),
            'declaringClass' => $declaring,
            'names' => $docReturn !== null ? $namesIn($docReturn, new ReflectionClass($declaring)) : (object) []
          ];
        };

        $traitFiles = $traitFilesOf($reflection);
        foreach ($reflection->getMethods(ReflectionMethod::IS_PUBLIC) as $method) {
          $out['methods'][] = $describe($method, $traitFiles);
        }

        // A model's local scopes: scopeActive(), or Laravel 12's #[Scope] on any visibility
        if ($reflection->isSubclassOf('Illuminate' . chr(92) . 'Database' . chr(92) . 'Eloquent' . chr(92) . 'Model')) {
          $scopeAttribute = implode(chr(92), ['Illuminate', 'Database', 'Eloquent', 'Attributes', 'Scope']);
          foreach ($reflection->getMethods() as $method) {
            $marked = method_exists($method, 'getAttributes') && count($method->getAttributes($scopeAttribute)) > 0;
            if ($marked || ($method->isPublic() && preg_match('#^scope[A-Z]#', $method->getName()))) {
              $out['scopes'][] = $describe($method, $traitFiles);
            }
          }
        }

        // Docblocks: the class, its parents, its traits; then each @mixin the same way
        $seenOwners = [];
        $addDocs = function (ReflectionClass $class, int $level) use (&$addDocs, &$out, &$seenOwners, $describe, $traitFilesOf, $namesIn) {
          $owners = [];
          for ($c = $class; $c; $c = $c->getParentClass()) $owners[] = $c;
          $traits = function_exists('class_uses_recursive') ? class_uses_recursive($class->getName()) : [];
          foreach ($traits as $trait) $owners[] = new ReflectionClass($trait);
          $mixins = [];
          foreach ($owners as $owner) {
            $name = $owner->getName();
            if (isset($seenOwners[$name])) continue;
            $seenOwners[$name] = true;
            $doc = $owner->getDocComment() ?: '';
            if ($doc === '') continue;
            $out['docs'][] = ['owner' => $name, 'doc' => $doc, 'names' => $namesIn($doc, $owner)];
            if (preg_match_all('#@mixin[ \t]+([^ \t\r\n<]+)#', $doc, $found)) {
              foreach ($found[1] as $mixin) {
                $mixin = ltrim($mixin, chr(92));
                $namespace = $owner->getNamespaceName();
                if (!class_exists($mixin) && $namespace !== '' && class_exists($namespace . chr(92) . $mixin)) {
                  $mixin = $namespace . chr(92) . $mixin;
                }
                if (class_exists($mixin)) $mixins[] = $mixin;
              }
            }
          }
          if ($level >= 3) return;
          foreach ($mixins as $mixin) {
            if (isset($seenOwners[$mixin])) continue;
            $mixed = new ReflectionClass($mixin);
            $files = $traitFilesOf($mixed);
            foreach ($mixed->getMethods(ReflectionMethod::IS_PUBLIC) as $method) {
              $out['methods'][] = $describe($method, $files);
            }
            $addDocs($mixed, $level + 1);
          }
        };
        $addDocs($reflection, 0);

        foreach ($reflection->getProperties(ReflectionProperty::IS_PUBLIC) as $property) {
          $out['properties'][] = [
            'name' => $property->getName(),
            'type' => $typeName($property->getType()),
            'readOnly' => method_exists($property, 'isReadOnly') && $property->isReadOnly(),
            'isStatic' => $property->isStatic()
          ];
        }

        foreach ($reflection->getReflectionConstants() as $constant) {
          if (!$constant->isPublic()) continue;
          $value = $constant->getValue();
          $isCase = method_exists($constant, 'isEnumCase') && $constant->isEnumCase();
          if ($isCase) {
            $out['constants'][] = ['name' => $constant->getName(), 'kind' => 'case', 'value' => property_exists($value, 'value') ? (string) $value->value : null];
          } else {
            $out['constants'][] = ['name' => $constant->getName(), 'kind' => 'constant', 'value' => is_scalar($value) ? (string) $value : null];
          }
        }
      } catch (Throwable $e) {
        // not a class we can reflect: nothing to offer
      }
      echo json_encode($out);
    `

    try {
      const output = await this.executePhp(projectPath, phpScript)
      const members = mergeClassMembers(JSON.parse(output) as RawClassMembers)
      this.methodCache.set(cacheKey, { data: members, timestamp: Date.now() })
      return members
    } catch (error) {
      logger.error('Failed to get class members:', error)
      return { methods: [], properties: [], constants: [], ancestors: [] }
    }
  }

  private executePhp(cwd: string, script: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const proc = spawn(resolvePhpPath(), ['-r', script], { cwd })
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
          // Include both stdout and stderr for debugging
          const errorDetails = [
            `PHP exited with code ${code}`,
            stderr ? `stderr: ${stderr}` : '',
            stdout ? `stdout: ${stdout}` : ''
          ]
            .filter(Boolean)
            .join('\n')
          reject(new Error(errorDetails))
        }
      })

      proc.on('error', reject)

      const timer = setTimeout(() => {
        if (!proc.killed) {
          proc.kill()
          reject(new Error('Autocomplete timeout (15s)'))
        }
      }, 15000)
      proc.on('close', () => clearTimeout(timer))
    })
  }

  async getProjectFunctions(projectPath: string): Promise<FunctionInfo[]> {
    // Validate project path to prevent injection
    validateProjectPath(projectPath)

    // Check cache first (with TTL)
    const cached = this.functionCache.get(projectPath)
    if (this.isCacheValid(cached)) {
      return cached.data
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

      this.functionCache.set(projectPath, { data: functions, timestamp: Date.now() })
      return functions
    } catch (error) {
      logger.error('Failed to get project functions:', error)
      return []
    }
  }

  async getProjectFacades(projectPath: string): Promise<FacadeInfo[]> {
    // Validate project path to prevent injection
    validateProjectPath(projectPath)

    // Check cache first (with TTL)
    const cached = this.facadeCache.get(projectPath)
    if (this.isCacheValid(cached)) {
      return cached.data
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

      // === DYNAMIC FACADE DISCOVERY ===
      // 1. Load facades from AliasLoader (works for Laravel 11+ and earlier versions)
      $aliasLoader = Illuminate\\Foundation\\AliasLoader::getInstance();
      $aliases = $aliasLoader->getAliases();
      foreach ($aliases as $alias => $facadeClass) {
        if (is_string($facadeClass) && class_exists($facadeClass)) {
          // Loading the class makes it available in get_declared_classes()
        }
      }

      // 2. Scan facade directories (catches unregistered facades)
      $facadePaths = [
        base_path('vendor/laravel/framework/src/Illuminate/Support/Facades'),
        app_path('Facades'),
      ];

      foreach ($facadePaths as $facadePath) {
        if (is_dir($facadePath)) {
          foreach (glob($facadePath . '/*.php') as $file) {
            $filename = basename($file, '.php');
            // Determine namespace based on path
            if (strpos($facadePath, 'vendor/laravel') !== false) {
              $className = 'Illuminate\\\\Support\\\\Facades\\\\' . $filename;
            } else {
              $className = 'App\\\\Facades\\\\' . $filename;
            }
            if (class_exists($className)) {
              // Loading the class makes it available in get_declared_classes()
            }
          }
        }
      }

      // 3. Now scan all declared classes for Facade subclasses
      foreach (get_declared_classes() as $class) {
        try {
          $reflection = new ReflectionClass($class);

          // Check if it extends Facade
          if ($reflection->isSubclassOf('Illuminate\\Support\\Facades\\Facade')) {
            $parts = explode($backslash, $class);
            $shortName = end($parts);

            // Dynamically resolve the accessor class
            $accessorClass = null;

            try {
              // Method 1: Try getFacadeRoot() which returns the resolved instance
              $root = $class::getFacadeRoot();
              if (is_object($root)) {
                $accessorClass = get_class($root);

                // For Manager classes (MailManager, CacheManager, etc.), get the default driver
                // because methods like to(), send() are on the driver, not the manager
                // Check if class has driver() method (Manager pattern)
                if (method_exists($root, 'driver')) {
                  try {
                    $driver = $root->driver();
                    if (is_object($driver)) {
                      $accessorClass = get_class($driver);
                    }
                  } catch (Exception $driverEx) {}
                }
              }
            } catch (Exception $e) {
              // Method 2: Fall back to getFacadeAccessor() + container resolution
              try {
                if (method_exists($class, 'getFacadeAccessor')) {
                  $method = $reflection->getMethod('getFacadeAccessor');
                  $method->setAccessible(true);
                  $accessor = $method->invoke(null);
                  if (is_string($accessor)) {
                    // Try to resolve from container
                    try {
                      $resolved = app($accessor);
                      if (is_object($resolved)) {
                        $accessorClass = get_class($resolved);
                      }
                    } catch (Exception $e2) {
                      // If accessor looks like a class name, use it directly
                      if (class_exists($accessor)) {
                        $accessorClass = $accessor;
                      }
                    }
                  } elseif (is_object($accessor)) {
                    $accessorClass = get_class($accessor);
                  }
                }
              } catch (Exception $e2) {}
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

      this.facadeCache.set(projectPath, { data: uniqueFacades, timestamp: Date.now() })
      return uniqueFacades
    } catch (error) {
      logger.error('Failed to get project facades:', error)
      return []
    }
  }

  async getModelProperties(modelClass: string, projectPath: string): Promise<ModelPropertyInfo[]> {
    // Validate inputs to prevent injection
    validateProjectPath(projectPath)
    validatePhpClassName(modelClass)

    const cacheKey = `${projectPath}:${modelClass}`

    // Check cache first (with TTL)
    const cached = this.modelPropertiesCache.get(cacheKey)
    if (this.isCacheValid(cached, FRESH_TTL_MS)) {
      return cached.data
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
        // Short names as the class's own file reads them: its use lines, then its namespace, then
        // global; @template names (TModel) are never classes
        $bs = chr(92);
        $contexts = [];
        $contextOf = function (ReflectionClass $c) use (&$contexts, $bs) {
          $name = $c->getName();
          if (isset($contexts[$name])) return $contexts[$name];
          $uses = [];
          $file = $c->getFileName();
          if ($file && is_file($file)) {
            $pattern = '#^use[ \t]+([A-Za-z0-9_' . $bs . $bs . ']+)(?:[ \t]+as[ \t]+([A-Za-z0-9_]+))?[ \t]*;#m';
            if (preg_match_all($pattern, file_get_contents($file), $found, PREG_SET_ORDER)) {
              foreach ($found as $u) {
                $full = ltrim($u[1], $bs);
                $parts = explode($bs, $full);
                $uses[isset($u[2]) && $u[2] !== '' ? $u[2] : end($parts)] = $full;
              }
            }
          }
          $templates = [];
          for ($p = $c; $p; $p = $p->getParentClass()) {
            if (preg_match_all('#@template(?:-covariant|-contravariant)?[ \t]+([A-Za-z_][A-Za-z0-9_]*)#', $p->getDocComment() ?: '', $t)) {
              foreach ($t[1] as $n) $templates[$n] = true;
            }
          }
          return $contexts[$name] = ['ns' => $c->getNamespaceName(), 'uses' => $uses, 'templates' => $templates];
        };
        $exists = function ($n) {
          return class_exists($n) || interface_exists($n) || (function_exists('enum_exists') && enum_exists($n));
        };
        $resolveName = function (string $name, ReflectionClass $c) use ($contextOf, $exists, $bs) {
          $ctx = $contextOf($c);
          $name = ltrim($name, $bs);
          $parts = explode($bs, $name);
          if (isset($ctx['uses'][$parts[0]])) {
            $parts[0] = $ctx['uses'][$parts[0]];
            return implode($bs, $parts);
          }
          if ($ctx['ns'] !== '' && $exists($ctx['ns'] . $bs . $name)) return $ctx['ns'] . $bs . $name;
          if ($exists($name)) return $name;
          return null;
        };
        $namesIn = function (string $text, ReflectionClass $c) use ($contextOf, $resolveName, $bs) {
          $ctx = $contextOf($c);
          $map = [];
          $pattern = '#(?<![A-Za-z0-9_$' . $bs . $bs . '])([A-Z][A-Za-z0-9_]*(?:' . $bs . $bs . '[A-Za-z_][A-Za-z0-9_]*)*)#';
          if (!preg_match_all($pattern, $text, $m)) return $map;
          foreach (array_unique($m[1]) as $name) {
            if (isset($ctx['templates'][$name])) continue;
            $resolved = $resolveName($name, $c);
            if ($resolved !== null) $map[$name] = $bs . $resolved;
          }
          return (object) $map;
        };
        $seen = [];
        $sourceOf = function (ReflectionMethod $method) {
          $file = $method->getFileName();
          if (!$file || !$method->getStartLine()) return '';
          return implode('', array_slice(file($file), $method->getStartLine() - 1, $method->getEndLine() - $method->getStartLine() + 1));
        };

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

          // A relationship by its return type (HasOne, BelongsTo…), or by the call in its body
          $source = $sourceOf($method);
          $relType = null;
          $returnType = $method->getReturnType();
          if ($returnType instanceof ReflectionNamedType && !$returnType->isBuiltin()
            && is_subclass_of($returnType->getName(), 'Illuminate\\Database\\Eloquent\\Relations\\Relation')) {
            $parts = explode(chr(92), $returnType->getName());
            $relType = lcfirst(end($parts));
          }
          foreach ($relationshipTypes as $candidate) {
            if (preg_match('/->\\s*' . $candidate . '\\s*\\(/', $source)) {
              $relType = $relType ?? $candidate;
              break;
            }
          }
          if ($relType !== null && !isset($seen[$methodName])) {
            // Extract related model if possible
            $relatedModel = null;
            if (preg_match('/' . $relType . '\\s*\\(\\s*([A-Za-z0-9_\\\\\\\\]+)::class/', $source, $matches)) {
              // as the model's file imports it (Billing\\Account, not the first Account found)
              $relatedModel = $resolveName($matches[1], $reflection) ?? $matches[1];
            }
            $result[] = [
              'name' => $methodName,
              'type' => 'relationship',
              'relationshipType' => $relType,
              'relatedModel' => $relatedModel
            ];
            $seen[$methodName] = true;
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

        // New-style accessors: a method returning Attribute, by its type or by Attribute::make in it
        foreach ($reflection->getMethods(ReflectionMethod::IS_PROTECTED | ReflectionMethod::IS_PUBLIC) as $method) {
          // Skip magic methods and inherited methods
          if (strpos($method->getName(), '__') === 0) continue;
          if ($method->getDeclaringClass()->getName() !== $modelClass) continue;
          if ($method->getNumberOfRequiredParameters() > 0) continue;

          $returnType = $method->getReturnType();
          $typeName = $returnType instanceof ReflectionNamedType ? $returnType->getName() : null;
          $isAccessor = $typeName === 'Illuminate\\Database\\Eloquent\\Casts\\Attribute'
            || $typeName === 'Attribute'
            || ($returnType === null && preg_match('/(Attribute::(make|get|set)\\s*\\(|new\\s+Attribute\\s*\\()/', $sourceOf($method)));
          if ($isAccessor) {
            // Convert camelCase method name to snake_case attribute name
            $snakeName = strtolower(preg_replace('/([a-z])([A-Z])/', '$1_$2', $method->getName()));
            if (!isset($seen[$snakeName])) {
              $result[] = ['name' => $snakeName, 'type' => 'accessor'];
              $seen[$snakeName] = true;
            }
          }
        }

        // @property lines (written by hand or by ide-helper), the model's and its traits':
        // @property-read is computed (an accessor), @property-write is set only
        $docs = [$reflection->getDocComment() ?: ''];
        if (function_exists('class_uses_recursive')) {
          foreach (class_uses_recursive($modelClass) as $trait) {
            $docs[] = (new ReflectionClass($trait))->getDocComment() ?: '';
          }
        }
        foreach ($docs as $doc) {
          if (!preg_match_all('/@property(-read|-write)?\\s+(?:([^\\s$]+)\\s+)?\\$(\\w+)/', $doc, $tags, PREG_SET_ORDER)) continue;
          foreach ($tags as $tag) {
            if ($tag[1] === '-write' || isset($seen[$tag[3]])) continue;
            $seen[$tag[3]] = true;
            $result[] = $tag[1] === '-read'
              ? ['name' => $tag[3], 'type' => 'accessor']
              : ['name' => $tag[3], 'type' => 'attribute', 'dataType' => $tag[2] !== '' ? $tag[2] : 'mixed'];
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

      this.modelPropertiesCache.set(cacheKey, { data: properties, timestamp: Date.now() })
      return properties
    } catch (error) {
      logger.error('Failed to get model properties:', error)
      return []
    }
  }

  /**
   * The keys a string argument takes: config keys (dotted, 4 deep), route names, the names in
   * the project's .env (read here, never a value) and table names (none when the database is
   * down). Config, routes and tables boot the app, so all are cached a minute.
   */
  async getStringKeys(kind: StringKeyKind, projectPath: string): Promise<string[]> {
    if (!STRING_KEY_KINDS.includes(kind)) throw new Error(`Unknown key kind: ${String(kind)}`)
    validateProjectPath(projectPath)

    const cacheKey = `${projectPath}:${kind}`
    const cached = this.keysCache.get(cacheKey)
    if (this.isCacheValid(cached, KEYS_TTL_MS)) return cached.data

    // .env is read here, never by PHP: only its names are kept (envNames skips multi-line values)
    if (kind === 'env') {
      const names = await readFile(join(projectPath, '.env'), 'utf8')
        .then(envNames)
        .catch(() => [] as string[])
      this.keysCache.set(cacheKey, { data: names, timestamp: Date.now() })
      return names
    }

    const sanitizedPath = sanitizeProjectPath(projectPath)
    const phpScript = `
      require_once '${sanitizedPath}/vendor/autoload.php';
      $out = [];
      try {
        $app = require_once '${sanitizedPath}/bootstrap/app.php';
        $app->make(implode(chr(92), ['Illuminate', 'Contracts', 'Console', 'Kernel']))->bootstrap();
        $kind = '${kind}';
        if ($kind === 'config') {
          $walk = function ($items, $prefix, $depth) use (&$walk, &$out) {
            foreach ($items as $key => $value) {
              if (!is_string($key)) continue;
              $full = $prefix === '' ? $key : $prefix . '.' . $key;
              $out[] = $full;
              if (is_array($value) && $depth < 3) $walk($value, $full, $depth + 1);
            }
          };
          $walk(config()->all(), '', 0);
        } elseif ($kind === 'route') {
          foreach (app('router')->getRoutes()->getRoutesByName() as $name => $route) $out[] = $name;
        } elseif ($kind === 'table') {
          // getTables() since Laravel 11; getAllTables() before it (rows whose first value is the name)
          $schema = app('db')->connection()->getSchemaBuilder();
          if (method_exists($schema, 'getTables')) {
            foreach ($schema->getTables() as $table) $out[] = is_array($table) ? $table['name'] : (string) $table;
          } elseif (method_exists($schema, 'getAllTables')) {
            foreach ($schema->getAllTables() as $row) {
              $values = array_values((array) $row);
              if (isset($values[0]) && is_string($values[0])) $out[] = $values[0];
            }
          }
        }
      } catch (Throwable $e) {
        // a project that does not boot, a database that is down: nothing to offer
      }
      echo json_encode(array_values(array_unique($out)));
    `
    try {
      const keys = (JSON.parse(await this.executePhp(projectPath, phpScript)) as unknown[]).filter(
        (k): k is string => typeof k === 'string'
      )
      this.keysCache.set(cacheKey, { data: keys, timestamp: Date.now() })
      return keys
    } catch (error) {
      logger.error('Failed to get string keys:', error)
      return []
    }
  }

  clearCache(projectPath?: string): void {
    if (projectPath) {
      this.classCache.delete(projectPath)
      this.functionCache.delete(projectPath)
      this.facadeCache.delete(projectPath)
      for (const key of this.keysCache.keys()) {
        if (key.startsWith(projectPath)) this.keysCache.delete(key)
      }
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
      this.modelPropertiesCache.clear()
      this.keysCache.clear()
    }
  }
}
