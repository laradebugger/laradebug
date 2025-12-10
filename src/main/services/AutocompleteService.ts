import { spawn } from 'child_process'
import * as path from 'path'

export interface ClassInfo {
  name: string
  shortName: string
  namespace: string
  filePath: string
  isVendor: boolean
}

export interface MethodInfo {
  name: string
  parameters: { name: string; type: string | null; hasDefault: boolean }[]
  returnType: string | null
  visibility: 'public' | 'protected' | 'private'
  isStatic: boolean
}

export interface FunctionInfo {
  name: string
  parameters: { name: string; type: string | null; hasDefault: boolean }[]
  returnType: string | null
  isUserDefined: boolean
}

export interface FacadeInfo {
  name: string
  fullName: string
  accessorClass: string | null
}

export class AutocompleteService {
  private classCache: Map<string, ClassInfo[]> = new Map()
  private methodCache: Map<string, MethodInfo[]> = new Map()
  private functionCache: Map<string, FunctionInfo[]> = new Map()
  private facadeCache: Map<string, FacadeInfo[]> = new Map()
  private eloquentMethodsCache: Map<string, MethodInfo[]> = new Map()

  async getProjectClasses(projectPath: string): Promise<ClassInfo[]> {
    // Check cache first
    if (this.classCache.has(projectPath)) {
      return this.classCache.get(projectPath)!
    }

    const classmapPath = path.join(projectPath, 'vendor/composer/autoload_classmap.php')
    const vendorPath = path.join(projectPath, 'vendor')

    // Use chr(92) for backslash to avoid escaping issues
    // Note: No <?php tag when using php -r
    const phpScript = `
      $classmap = @include '${classmapPath}';
      if (!is_array($classmap)) {
        echo json_encode([]);
        exit;
      }

      $vendorPath = realpath('${vendorPath}');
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
      console.error('Failed to get project classes:', error)
      return []
    }
  }

  async getClassMethods(className: string, projectPath: string): Promise<MethodInfo[]> {
    const cacheKey = `${projectPath}:${className}`

    if (this.methodCache.has(cacheKey)) {
      return this.methodCache.get(cacheKey)!
    }

    // Note: No <?php tag when using php -r
    const phpScript = `
      require_once '${projectPath}/vendor/autoload.php';

      try {
        $reflection = new ReflectionClass('${className}');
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
      console.error('Failed to get class methods:', error)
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
    // Check cache first
    if (this.functionCache.has(projectPath)) {
      return this.functionCache.get(projectPath)!
    }

    // This PHP script boots Laravel and gets all defined functions
    // including user-defined helpers from app/helpers.php or similar
    const phpScript = `
      require_once '${projectPath}/vendor/autoload.php';

      // Boot Laravel to load all helpers
      $app = require_once '${projectPath}/bootstrap/app.php';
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
      console.error('Failed to get project functions:', error)
      return []
    }
  }

  async getProjectFacades(projectPath: string): Promise<FacadeInfo[]> {
    // Check cache first
    if (this.facadeCache.has(projectPath)) {
      return this.facadeCache.get(projectPath)!
    }

    // This PHP script finds all Facade classes in the project
    const phpScript = `
      require_once '${projectPath}/vendor/autoload.php';

      // Boot Laravel
      $app = require_once '${projectPath}/bootstrap/app.php';
      $kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);
      $kernel->bootstrap();

      $result = [];
      $backslash = chr(92);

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
            try {
              if (method_exists($class, 'getFacadeAccessor')) {
                // Use reflection to call protected method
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
                  } catch (Exception $e) {
                    $accessorClass = $accessor;
                  }
                }
              }
            } catch (Exception $e) {}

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
            'accessorClass' => null
          ];
        }
      }

      echo json_encode($result);
    `

    try {
      const output = await this.executePhp(projectPath, phpScript)
      const facades: FacadeInfo[] = JSON.parse(output)

      // Sort by name
      facades.sort((a, b) => a.name.localeCompare(b.name))

      // Remove duplicates (by short name)
      const seen = new Set<string>()
      const uniqueFacades = facades.filter((f) => {
        if (seen.has(f.name)) return false
        seen.add(f.name)
        return true
      })

      this.facadeCache.set(projectPath, uniqueFacades)
      return uniqueFacades
    } catch (error) {
      console.error('Failed to get project facades:', error)
      return []
    }
  }

  async getEloquentMethods(projectPath: string): Promise<MethodInfo[]> {
    // Check cache first
    if (this.eloquentMethodsCache.has(projectPath)) {
      return this.eloquentMethodsCache.get(projectPath)!
    }

    // Get all public methods from Eloquent Builder, Query Builder, and Model
    // These are the methods that can be called statically on Eloquent models via __callStatic
    const phpScript = `
      require_once '${projectPath}/vendor/autoload.php';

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
      console.error('Failed to get Eloquent methods:', error)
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
    } else {
      this.classCache.clear()
      this.methodCache.clear()
      this.functionCache.clear()
      this.facadeCache.clear()
      this.eloquentMethodsCache.clear()
    }
  }
}
