<?php
/*
 * Laradebug runner.
 *
 * The app fills in the two placeholders in the last line (the user's code
 * and the JSON options, both base64) and sends this text through
 * `php artisan tinker --execute`, so Laravel is booted and vendor/ is
 * autoloaded. Nothing is written into the project.
 *
 * Everything the runner reports goes to stdout as one-line records:
 * "\x1E" + "LD " + JSON + "\n". Text outside records is what the user's
 * code printed. Records are written as things happen, so dd(), exit,
 * exceptions, fatal errors and a killed process all keep what ran before.
 *
 * PHP 7.4 syntax on purpose: this runs on every project Tinker supports.
 */

if (!class_exists('LaradebugRunner', false)) {
    final class LaradebugRunner
    {
        const RS = "\x1E";
        const OUTPUT_CALLS = ['dump', 'dd', 'var_dump', 'var_export', 'print_r', 'ray', 'printf', 'error_log'];
        const LABEL_LENGTH = 60;
        const BODY_LIMIT = 1048576;
        const BODY_KEEP = 65536;

        /** @var array */
        public static $options = [];
        /** @var bool */
        public static $ended = false;
        /** @var array<int, array> pending HTTP requests keyed by spl_object_id of the request */
        public static $requests = [];
        /** @var array<int, float> */
        public static $requestStart = [];
        /** @var array<string, array[]> Guzzle transfer timings by "METHOD url", oldest first */
        public static $timings = [];
        /** @var array|null the top-level statement running now: ['line' => int, 'block' => int|null] */
        public static $origin = null;
        /** @var \Symfony\Component\VarDumper\Dumper\CliDumper|null */
        private static $dumper = null;
        /** @var \Symfony\Component\VarDumper\Cloner\VarCloner|null */
        private static $cloner = null;

        public static function main($codeBase64, $optionsBase64)
        {
            self::$options = json_decode(base64_decode($optionsBase64), true) ?: [];
            $code = base64_decode($codeBase64);

            register_shutdown_function([self::class, 'onShutdown']);
            self::installCaptures();

            if ((self::$options['mode'] ?? 'tinker') === 'result') {
                self::runForResult($code);
                return;
            }

            $rewritten = self::rewrite($code, self::$options['resultMode'] ?? 'auto');
            self::emit(['type' => 'start', 'parser' => $rewritten['parser'], 'mode' => $rewritten['mode']]);
            if ($rewritten['parser'] === null) {
                self::emit([
                    'type' => 'notice',
                    'message' => 'nikic/php-parser was not found in vendor/, so expression results are not shown. It ships with laravel/tinker.'
                ]);
            }
            if ($rewritten['error'] !== null) {
                self::emit(['type' => 'parseError', 'message' => $rewritten['error']['message'], 'line' => $rewritten['error']['line']]);
                self::finish('parseError');
                return;
            }

            set_error_handler([self::class, 'onError']);
            try {
                self::execute($rewritten['code']);
            } catch (\Throwable $e) {
                self::emit(self::describeException($e));
                self::finish('exception');
                return;
            } finally {
                restore_error_handler();
            }
            self::finish('ok');
        }

        /** Runs the user's code. Only $__ld_code is in scope so nothing of ours leaks into it. */
        private static function execute($__ld_code)
        {
            eval($__ld_code);
        }

        /** Called before every top-level statement that can run code, so captures know where they came from. */
        public static function at($line, $block)
        {
            self::$origin = ['line' => (int) $line, 'block' => $block === null ? null : (int) $block];
        }

        /**
         * Warnings, notices and deprecations become their own records instead of
         * text from psysh; the errors psysh would turn into exceptions still are.
         */
        public static function onError($level, $message, $file, $line)
        {
            if (!(error_reporting() & $level)) {
                return false; // suppressed with @ or by the ini setting
            }
            if ($level === E_USER_ERROR || $level === E_RECOVERABLE_ERROR) {
                throw new \ErrorException($message, 0, $level, $file, $line);
            }
            $frame = self::frame($file, $line, null);
            self::emit([
                'type' => 'warning',
                'level' => self::errorLevelName($level),
                'message' => $message,
                'line' => $frame['line'],
                'file' => $frame['file'],
                'isUser' => $frame['isUser'],
                'origin' => self::$origin
            ]);
            return true;
        }

        private static function errorLevelName($level)
        {
            switch ($level) {
                case E_WARNING:
                case E_USER_WARNING:
                case E_CORE_WARNING:
                case E_COMPILE_WARNING:
                    return 'Warning';
                case E_NOTICE:
                case E_USER_NOTICE:
                    return 'Notice';
                case E_DEPRECATED:
                case E_USER_DEPRECATED:
                    return 'Deprecated';
                default:
                    return 'Error';
            }
        }

        /** Database mode: the code is a closure body that returns a value. */
        private static function runForResult($code)
        {
            try {
                $value = eval('return (function () { ' . $code . ' })();');
                self::emit(['type' => 'result', 'data' => $value]);
                self::finish('ok');
            } catch (\Throwable $e) {
                self::emit(self::describeException($e));
                self::finish('exception');
            }
        }

        public static function finish($reason)
        {
            self::$ended = true;
            self::emit(['type' => 'end', 'reason' => $reason]);
        }

        /** exit()/dd() and fatal errors end up here without finish() having run. */
        public static function onShutdown()
        {
            if (self::$ended) {
                return;
            }
            $error = error_get_last();
            $fatal = [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR];
            if ($error !== null && in_array($error['type'], $fatal, true)) {
                $frame = self::frame($error['file'], $error['line'], null);
                self::emit([
                    'type' => 'exception',
                    'class' => 'Fatal error',
                    'message' => $error['message'],
                    'line' => $frame['isUser'] ? $frame['line'] : null,
                    'frames' => [$frame],
                    'previous' => null
                ]);
                self::finish('fatal');
                return;
            }
            self::finish('exit');
        }

        public static function emit(array $record)
        {
            $flags = JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR;
            if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) {
                $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
            }
            $json = json_encode($record, $flags);
            if ($json === false) {
                $json = json_encode(['type' => 'notice', 'message' => 'A ' . $record['type'] . ' record could not be encoded: ' . json_last_error_msg()]);
            }
            // Straight to STDOUT, not echo: PsySH 0.12.2x (Tinker 3, Laravel 13) strips control
            // characters from echoed output, the record separator among them. PsySH flushes the
            // user's output on every write, so records still land in order between it.
            $line = "\n" . self::RS . 'LD ' . $json . "\n";
            if (defined('STDOUT')) {
                fwrite(STDOUT, $line);
                fflush(STDOUT);
            } else {
                echo $line;
            }
        }

        /** Called from the rewritten code around every top-level expression statement. */
        public static function show($index, $label, $line, $value)
        {
            $record = ['type' => 'block', 'index' => $index, 'label' => $label, 'line' => $line, 'dump' => self::dumpToString($value)];
            try {
                $record['value'] = self::capture($value);
            } catch (\Throwable $e) {
                // the text dump is still there
            }
            self::emit($record);
            return $value;
        }

        private static function dumpToString($value)
        {
            if (self::$dumper === null) {
                $limits = self::valueLimits();
                self::$cloner = new \Symfony\Component\VarDumper\Cloner\VarCloner();
                self::$cloner->setMaxItems($limits['items']);
                self::$cloner->setMinDepth(0); // the limit applies from the top level, like the tree
                self::$cloner->setMaxString($limits['string']);
                self::$dumper = new \Symfony\Component\VarDumper\Dumper\CliDumper();
                self::$dumper->setColors(false);
            }
            return rtrim((string) self::$dumper->dump(self::$cloner->cloneVar($value), true));
        }

        // ---- rewriting --------------------------------------------------------

        /**
         * @param string $resultMode 'auto' | 'all' | 'explicit'
         * @return array{code: ?string, parser: ?string, mode: string, error: ?array{message: string, line: int}}
         */
        public static function rewrite($code, $resultMode = 'auto')
        {
            // A pasted open tag is dropped but the whitespace around it stays, so lines keep their numbers;
            // "<?php " without a newline then puts the first statement on line 1
            $code = preg_replace('/^(\s*)<\?php/', '$1', $code, 1);
            $source = '<?php ' . $code;

            $parser = self::makeParser();
            if ($parser === null) {
                return ['code' => self::stripOpenTag($source), 'parser' => null, 'mode' => 'explicit', 'error' => null];
            }

            try {
                $statements = $parser['parser']->parse($source);
            } catch (\PhpParser\Error $e) {
                // Like psysh: a missing final semicolon is not an error
                if (strpos($e->getRawMessage(), 'unexpected EOF') === false && strpos($e->getRawMessage(), 'unexpected end of file') === false) {
                    return ['code' => null, 'parser' => $parser['version'], 'mode' => 'all', 'error' => ['message' => $e->getRawMessage(), 'line' => $e->getStartLine()]];
                }
                try {
                    $source .= ';';
                    $statements = $parser['parser']->parse($source);
                } catch (\PhpParser\Error $retry) {
                    return ['code' => null, 'parser' => $parser['version'], 'mode' => 'all', 'error' => ['message' => $e->getRawMessage(), 'line' => $e->getStartLine()]];
                }
            }

            $topLevel = self::topLevelStatements($statements ?: []);
            // 'auto': code that prints or returns something has chosen its own output
            $explicit = $resultMode === 'explicit'
                || ($resultMode !== 'all' && self::printsSomething($statements ?: [], $topLevel));

            $edits = [];
            $index = 0;
            foreach ($topLevel as $statement) {
                $expr = null;
                if ($statement instanceof \PhpParser\Node\Stmt\Return_ && $statement->expr !== null) {
                    // `return $x;` shows $x in every mode, and still ends the run
                    $expr = $statement->expr;
                } elseif ($statement instanceof \PhpParser\Node\Stmt\Expression && !$explicit && !self::isOutputExpression($statement->expr)) {
                    $expr = $statement->expr;
                }
                $block = null;
                if ($expr !== null) {
                    $index++;
                    $block = $index;
                    $start = $expr->getStartFilePos();
                    $end = $expr->getEndFilePos();
                    $text = substr($source, $start, $end - $start + 1);
                    $label = preg_replace('/\s+/', ' ', trim($text));
                    if (mb_strlen($label) > self::LABEL_LENGTH) {
                        $label = mb_substr($label, 0, self::LABEL_LENGTH) . '…';
                    }
                    // rank 1: applied before the marker at an equal offset, so the marker ends up first
                    $edits[] = [$start, '\\LaradebugRunner::show(' . $index . ', ' . var_export($label, true) . ', ' . $expr->getStartLine() . ', ', 1];
                    $edits[] = [$end + 1, ')', 1];
                }
                if (self::runsCode($statement, $source)) {
                    // The marker shares the statement's line, so nothing moves
                    $edits[] = [$statement->getStartFilePos(), '\\LaradebugRunner::at(' . $statement->getStartLine() . ', ' . ($block === null ? 'null' : $block) . '); ', 2];
                }
            }

            // Apply from the end so earlier offsets stay valid; at one offset the lower rank goes in first and ends up last
            usort($edits, function ($a, $b) {
                return $b[0] <=> $a[0] ?: $a[2] <=> $b[2];
            });
            foreach ($edits as $edit) {
                $source = substr($source, 0, $edit[0]) . $edit[1] . substr($source, $edit[0]);
            }

            return ['code' => self::stripOpenTag($source), 'parser' => $parser['version'], 'mode' => $explicit ? 'explicit' : 'all', 'error' => null];
        }

        /** True when the code prints anywhere (echo, print, dump, …) or returns a value at the top level. */
        private static function printsSomething(array $statements, array $topLevel)
        {
            foreach ($topLevel as $statement) {
                if ($statement instanceof \PhpParser\Node\Stmt\Return_ && $statement->expr !== null) {
                    return true;
                }
            }
            $finder = new \PhpParser\NodeFinder();
            return $finder->findFirst($statements, function ($node) {
                if ($node instanceof \PhpParser\Node\Stmt\Echo_
                    || $node instanceof \PhpParser\Node\Stmt\InlineHTML
                    || $node instanceof \PhpParser\Node\Expr\Print_) {
                    return true;
                }
                return $node instanceof \PhpParser\Node\Expr\FuncCall
                    && $node->name instanceof \PhpParser\Node\Name
                    && in_array(strtolower($node->name->toString()), self::OUTPUT_CALLS, true);
            }) !== null;
        }

        /** Statements the user wrote at the top level, looking inside a namespace declaration. */
        /**
         * Statements that execute something; declarations, imports and directives get no marker.
         * Inline HTML and `<?= … ?>` start outside PHP mode, where a marker would be printed as text.
         */
        private static function runsCode($statement, $source)
        {
            if ($statement instanceof \PhpParser\Node\Stmt\Echo_) {
                return substr($source, $statement->getStartFilePos(), 3) !== '<?=';
            }
            return $statement instanceof \PhpParser\Node\Stmt\Expression
                || $statement instanceof \PhpParser\Node\Stmt\Return_
                || $statement instanceof \PhpParser\Node\Stmt\If_
                || $statement instanceof \PhpParser\Node\Stmt\For_
                || $statement instanceof \PhpParser\Node\Stmt\Foreach_
                || $statement instanceof \PhpParser\Node\Stmt\While_
                || $statement instanceof \PhpParser\Node\Stmt\Do_
                || $statement instanceof \PhpParser\Node\Stmt\Switch_
                || $statement instanceof \PhpParser\Node\Stmt\TryCatch
                || $statement instanceof \PhpParser\Node\Stmt\Throw_
                || $statement instanceof \PhpParser\Node\Stmt\Unset_
                || $statement instanceof \PhpParser\Node\Stmt\Global_
                || $statement instanceof \PhpParser\Node\Stmt\Static_
                || $statement instanceof \PhpParser\Node\Stmt\Block;
        }

        private static function topLevelStatements(array $statements)
        {
            $result = [];
            foreach ($statements as $statement) {
                if ($statement instanceof \PhpParser\Node\Stmt\Namespace_) {
                    foreach ($statement->stmts ?: [] as $inner) {
                        $result[] = $inner;
                    }
                } else {
                    $result[] = $statement;
                }
            }
            return $result;
        }

        private static function stripOpenTag($source)
        {
            return preg_replace('/^<\?php/', '', $source, 1);
        }

        /** @return array{parser: \PhpParser\Parser, version: string}|null */
        private static function makeParser()
        {
            if (!class_exists(\PhpParser\ParserFactory::class)) {
                return null;
            }
            $factory = new \PhpParser\ParserFactory();
            if (method_exists($factory, 'createForHostVersion')) {
                return ['parser' => $factory->createForHostVersion(), 'version' => 'nikic/php-parser@5'];
            }
            $lexer = new \PhpParser\Lexer\Emulative([
                'usedAttributes' => ['comments', 'startLine', 'endLine', 'startFilePos', 'endFilePos']
            ]);
            return ['parser' => $factory->create(\PhpParser\ParserFactory::PREFER_PHP7, $lexer), 'version' => 'nikic/php-parser@4'];
        }

        /** Output calls print themselves; wrapping them would show their value twice. */
        private static function isOutputExpression($expr)
        {
            if ($expr instanceof \PhpParser\Node\Expr\Exit_
                || $expr instanceof \PhpParser\Node\Expr\Print_
                || $expr instanceof \PhpParser\Node\Expr\Include_) {
                return true;
            }
            // ray('x')->label('y'): walk down the chain to the call it started with
            while ($expr instanceof \PhpParser\Node\Expr\MethodCall
                || $expr instanceof \PhpParser\Node\Expr\NullsafeMethodCall) {
                $expr = $expr->var;
            }
            if ($expr instanceof \PhpParser\Node\Expr\FuncCall && $expr->name instanceof \PhpParser\Node\Name) {
                return in_array(strtolower($expr->name->toString()), self::OUTPUT_CALLS, true);
            }
            return false;
        }

        // ---- captures ---------------------------------------------------------

        private static function installCaptures()
        {
            if (!empty(self::$options['captureSql'])) {
                \Illuminate\Support\Facades\Event::listen(\Illuminate\Database\Events\QueryExecuted::class, function ($event) {
                    self::emit([
                        'type' => 'query',
                        'query' => $event->sql,
                        'bindings' => array_map([self::class, 'scalar'], array_values($event->bindings)),
                        'time' => $event->time,
                        'connection' => $event->connectionName,
                        'origin' => self::$origin
                    ]);
                });
            }
            if (!empty(self::$options['captureHttp'])) {
                self::installHttpCapture();
            }
            self::installLaraDumpsFrame();
        }

        /**
         * LaraDumps only takes application frames, and the code run here is eval'd inside psysh's
         * vendor/ path, so its dumps carry no line. Before each one is sent, hand it the frame of
         * the code run here (two `eval()'d code` markers, as ray() reports it), unless an app file
         * called it, which LaraDumps found itself. A beforeSend the project set still runs after.
         */
        private static function installLaraDumpsFrame()
        {
            $class = 'LaraDumps\\LaraDumpsCore\\LaraDumps';
            if (!class_exists($class) || !property_exists($class, 'beforeSend')) {
                return;
            }
            $theirs = $class::$beforeSend;
            $class::$beforeSend = function ($payload, $withFrame = true) use ($theirs) {
                if ($withFrame && is_object($payload) && method_exists($payload, 'setFrame')) {
                    foreach (debug_backtrace(DEBUG_BACKTRACE_IGNORE_ARGS) as $frame) {
                        $file = isset($frame['file']) ? $frame['file'] : '';
                        if ($file === '') {
                            continue;
                        }
                        if (substr_count($file, "eval()'d code") >= 2) {
                            $payload->setFrame(['file' => $file, 'line' => isset($frame['line']) ? $frame['line'] : 0]);
                            break;
                        }
                        if (strpos(str_replace('\\', '/', $file), '/vendor/') === false) {
                            break;
                        }
                    }
                }
                if ($theirs instanceof \Closure) {
                    $theirs($payload, $withFrame);
                }
            };
        }

        /** @var bool the request/response listeners are registered once per process */
        private static $httpListenersInstalled = false;

        /**
         * Timing through Guzzle's on_stats, merged into the project's own global
         * options (and chained after its own on_stats) so a provider's timeout,
         * proxy or verify settings keep working under capture. Public so a run
         * that replaces the global options can put the capture back.
         */
        public static function installHttpCapture()
        {
            $factory = \Illuminate\Support\Facades\Http::getFacadeRoot();
            if (method_exists($factory, 'globalOptions')) {
                $existing = \Closure::bind(function () {
                    return $this->globalOptions ?? [];
                }, $factory, get_class($factory))();
                $record = function ($stats) {
                    $h = $stats->getHandlerStats();
                    if (!isset($h['total_time'])) {
                        return;
                    }
                    $ms = function ($seconds) {
                        return (int) round(max(0, $seconds) * 1000);
                    };
                    $dns = $h['namelookup_time'] ?? 0;
                    $connect = $h['connect_time'] ?? 0;
                    $app = $h['appconnect_time'] ?? 0;
                    $pre = $h['pretransfer_time'] ?? 0;
                    $start = $h['starttransfer_time'] ?? 0;
                    $request = $stats->getRequest();
                    $key = strtoupper($request->getMethod()) . ' ' . (string) $request->getUri();
                    self::$timings[$key][] = [
                        'dns' => $ms($dns),
                        'connect' => $ms($connect - $dns),
                        'tls' => $app > 0 ? $ms($app - $connect) : 0,
                        'wait' => $ms($start - $pre),
                        'download' => $ms($h['total_time'] - $start)
                    ];
                };
                // Laravel calls value() on the stored options, so a closure keeps a closure-valued original working
                $factory->globalOptions(function () use ($existing, $record) {
                    $base = $existing instanceof \Closure ? $existing() : (is_array($existing) ? $existing : []);
                    $theirs = $base['on_stats'] ?? null;
                    $base['on_stats'] = function ($stats) use ($theirs, $record) {
                        $record($stats);
                        if (is_callable($theirs)) {
                            $theirs($stats);
                        }
                    };
                    return $base;
                });
            }
            if (self::$httpListenersInstalled) {
                return;
            }
            self::$httpListenersInstalled = true;
            {
                \Illuminate\Support\Facades\Event::listen(\Illuminate\Http\Client\Events\RequestSending::class, function ($event) {
                    $id = spl_object_id($event->request);
                    self::$requestStart[$id] = microtime(true);
                    $record = [
                        'id' => uniqid('http_'),
                        'timestamp' => date('c'),
                        'method' => $event->request->method(),
                        'url' => $event->request->url(),
                        'requestHeaders' => $event->request->headers(),
                        'requestBody' => null,
                        'statusCode' => null,
                        'responseHeaders' => [],
                        'responseBody' => null,
                        'duration' => null,
                        'error' => null,
                        'timing' => null,
                        'origin' => self::$origin
                    ];
                    $record['requestBody'] = self::cutBody($event->request->body(), $record, 'requestBodySize');
                    self::$requests[$id] = $record;
                });
                \Illuminate\Support\Facades\Event::listen(\Illuminate\Http\Client\Events\ResponseReceived::class, function ($event) {
                    $id = spl_object_id($event->request);
                    if (!isset(self::$requests[$id])) {
                        return;
                    }
                    $request = self::$requests[$id];
                    $request['statusCode'] = $event->response->status();
                    $request['responseHeaders'] = $event->response->headers();
                    $request['responseBody'] = self::cutBody($event->response->body(), $request, 'responseBodySize');
                    $request['duration'] = (int) round((microtime(true) - self::$requestStart[$id]) * 1000);
                    $key = strtoupper($request['method']) . ' ' . $request['url'];
                    if (!empty(self::$timings[$key])) {
                        $request['timing'] = array_shift(self::$timings[$key]);
                    }
                    unset(self::$requests[$id], self::$requestStart[$id]);
                    self::emit(['type' => 'request', 'request' => $request]);
                });
                \Illuminate\Support\Facades\Event::listen(\Illuminate\Http\Client\Events\ConnectionFailed::class, function ($event) {
                    // Laravel wraps the failed request in a new object, so find it by method and URL
                    $id = self::pendingRequestId($event->request);
                    if ($id === null) {
                        return;
                    }
                    $request = self::$requests[$id];
                    $request['error'] = 'Connection failed';
                    $request['duration'] = (int) round((microtime(true) - self::$requestStart[$id]) * 1000);
                    unset(self::$requests[$id], self::$requestStart[$id]);
                    self::emit(['type' => 'request', 'request' => $request]);
                });
            }
        }

        /** The pending request matching a (possibly re-wrapped) request object, oldest first. */
        private static function pendingRequestId($request)
        {
            $id = spl_object_id($request);
            if (isset(self::$requests[$id])) {
                return $id;
            }
            foreach (self::$requests as $pendingId => $pending) {
                if ($pending['method'] === $request->method() && $pending['url'] === $request->url()) {
                    return $pendingId;
                }
            }
            foreach (self::$requests as $pendingId => $pending) {
                return $pendingId;
            }
            return null;
        }

        /** Bodies over 1 MB keep their first 64 KB; the real size goes next to them. */
        private static function cutBody($body, array &$record, $sizeKey)
        {
            if (!is_string($body) || strlen($body) <= self::BODY_LIMIT) {
                return $body;
            }
            $record[$sizeKey] = strlen($body);
            return substr($body, 0, self::BODY_KEEP);
        }

        /** Bindings can hold objects; keep JSON flat and readable. */
        public static function scalar($value)
        {
            if ($value instanceof \DateTimeInterface) {
                return $value->format(\DateTimeInterface::ATOM);
            }
            if (is_object($value)) {
                return method_exists($value, '__toString') ? (string) $value : get_class($value);
            }
            return $value;
        }

        // ---- value capture ----------------------------------------------------

        const DEFAULT_MAX_ITEMS = 200;
        const DEFAULT_MAX_STRING = 10000;
        const DEFAULT_MAX_DEPTH = 8;

        /** @var array<int, true> objects on the path from the root to the node being built (cycles) */
        private static $seen = [];
        /** @var int nodes still allowed in the tree being built; every container is bounded, the whole tree too */
        private static $budget = 0;
        /** @var bool the budget ran out somewhere in this tree */
        private static $overBudget = false;

        /**
         * A value as a bounded JSON tree (see ValueNode in shared/types.ts).
         * Public so result-mode scripts (relation loads) can return one.
         */
        public static function capture($value)
        {
            $limits = self::valueLimits();
            self::$seen = [];
            self::$budget = $limits['items'] * 50;
            self::$overBudget = false;
            try {
                $root = self::node($value, 0, $limits);
                if (self::$overBudget && is_array($root)) {
                    $root['budget'] = true;
                }
                return $root;
            } finally {
                self::$seen = [];
            }
        }

        private static function valueLimits()
        {
            $o = isset(self::$options['valueLimits']) && is_array(self::$options['valueLimits']) ? self::$options['valueLimits'] : [];
            return [
                'items' => max(1, (int) ($o['maxItems'] ?? self::DEFAULT_MAX_ITEMS)),
                'string' => max(16, (int) ($o['maxString'] ?? self::DEFAULT_MAX_STRING)),
                'depth' => max(1, (int) ($o['maxDepth'] ?? self::DEFAULT_MAX_DEPTH)),
            ];
        }

        private static function node($value, $depth, array $limits)
        {
            if (self::$budget-- <= 0) {
                self::$overBudget = true;
                if (is_array($value) || is_object($value)) {
                    return ['t' => 'depth', 'class' => is_object($value) ? get_class($value) : null];
                }
            }
            if ($value === null) {
                return ['t' => 'null'];
            }
            if (is_bool($value)) {
                return ['t' => 'bool', 'v' => $value];
            }
            if (is_int($value)) {
                return ['t' => 'int', 'v' => $value];
            }
            if (is_float($value)) {
                if (is_nan($value)) {
                    return ['t' => 'float', 'v' => 'NAN'];
                }
                if (is_infinite($value)) {
                    return ['t' => 'float', 'v' => $value > 0 ? 'INF' : '-INF'];
                }
                return ['t' => 'float', 'v' => $value];
            }
            if (is_string($value)) {
                return self::stringNode($value, $limits);
            }
            if (is_resource($value)) {
                return ['t' => 'resource', 'kind' => get_resource_type($value)];
            }
            if (is_array($value)) {
                if ($depth >= $limits['depth']) {
                    return ['t' => 'depth', 'class' => null];
                }
                return self::arrayNode($value, $depth, $limits);
            }
            if (is_object($value)) {
                $id = spl_object_id($value);
                if (isset(self::$seen[$id])) {
                    return ['t' => 'ref', 'id' => $id];
                }
                if ($depth >= $limits['depth']) {
                    return ['t' => 'depth', 'class' => get_class($value)];
                }
                // only ancestors count: a value shared by siblings is captured again, a cycle is a ref
                self::$seen[$id] = true;
                try {
                    return self::objectNode($value, $id, $depth, $limits);
                } catch (\Throwable $e) {
                    return ['t' => 'object', 'class' => get_class($value), 'id' => $id, 'props' => [], 'count' => 0];
                } finally {
                    unset(self::$seen[$id]);
                }
            }
            // closed resources and anything new
            return ['t' => 'resource', 'kind' => gettype($value)];
        }

        private static function stringNode($value, array $limits)
        {
            $len = strlen($value);
            if ($len <= $limits['string']) {
                return ['t' => 'string', 'v' => $value, 'len' => $len];
            }
            $cut = function_exists('mb_strcut')
                ? mb_strcut($value, 0, $limits['string'], 'UTF-8')
                : substr($value, 0, $limits['string']);
            return ['t' => 'string', 'v' => $cut, 'len' => $len, 'cut' => true];
        }

        private static function arrayNode(array $value, $depth, array $limits)
        {
            $count = count($value);
            $items = [];
            $i = 0;
            foreach ($value as $k => $v) {
                if ($i++ >= $limits['items']) {
                    break;
                }
                $items[] = ['k' => $k, 'v' => self::node($v, $depth + 1, $limits)];
            }
            $node = ['t' => 'array', 'items' => $items, 'count' => $count, 'list' => self::isList($value)];
            if ($count > $limits['items']) {
                $node['cut'] = true;
            }
            return $node;
        }

        private static function isList(array $array)
        {
            $expected = 0;
            foreach ($array as $key => $_) {
                if ($key !== $expected++) {
                    return false;
                }
            }
            return true;
        }

        private static function objectNode($value, $id, $depth, array $limits)
        {
            $class = get_class($value);
            if ($value instanceof \DateTimeInterface) {
                return ['t' => 'date', 'class' => $class, 'v' => $value->format(\DateTimeInterface::ATOM), 'tz' => $value->getTimezone()->getName()];
            }
            if ($value instanceof \Closure) {
                $fn = new \ReflectionFunction($value);
                $params = [];
                foreach ($fn->getParameters() as $param) {
                    $type = $param->getType();
                    $typeName = $type instanceof \ReflectionNamedType ? $type->getName() . ' ' : '';
                    $params[] = $typeName . '$' . $param->getName();
                }
                return ['t' => 'closure', 'sig' => 'function (' . implode(', ', $params) . ')', 'file' => $fn->getFileName() ?: null, 'line' => $fn->getStartLine() ?: null];
            }
            if (interface_exists('UnitEnum') && $value instanceof \UnitEnum) {
                return ['t' => 'enum', 'class' => $class, 'case' => $value->name, 'value' => $value instanceof \BackedEnum ? $value->value : null];
            }
            if ($value instanceof \Illuminate\Database\Eloquent\Model) {
                return self::modelNode($value, $id, $depth, $limits);
            }
            if ($value instanceof \Illuminate\Support\Collection) {
                return self::collectionNode($value, $id, $depth, $limits);
            }
            $props = [];
            $count = 0;
            foreach ((array) $value as $k => $v) {
                $count++;
                if (count($props) >= $limits['items']) {
                    continue;
                }
                $k = (string) $k;
                $name = $k;
                $vis = 'public';
                if ($k !== '' && $k[0] === "\0") {
                    // "\0*\0name" is protected, "\0Class\0name" is private; an anonymous
                    // class name holds a "\0" itself, so the name is the last segment
                    $name = substr($k, strrpos($k, "\0") + 1);
                    $vis = substr($k, 1, 2) === "*\0" ? 'protected' : 'private';
                }
                $props[] = ['n' => $name, 'vis' => $vis, 'v' => self::node($v, $depth + 1, $limits)];
            }
            $node = ['t' => 'object', 'class' => $class, 'id' => $id, 'props' => $props, 'count' => $count];
            if ($count > $limits['items']) {
                $node['cut'] = true;
            }
            return $node;
        }

        private static function modelNode($model, $id, $depth, array $limits)
        {
            $attributes = [];
            $casts = $model->getCasts();
            $i = 0;
            foreach ($model->getAttributes() as $name => $rawValue) {
                if ($i++ >= $limits['items']) {
                    break;
                }
                try {
                    $v = $model->getAttribute($name);
                } catch (\Throwable $e) {
                    $v = $rawValue;
                }
                $attributes[] = ['n' => $name, 'vis' => 'public', 'v' => self::node($v, $depth + 1, $limits)];
            }
            $dirty = [];
            foreach (self::dirtyNames($model) as $name) {
                try {
                    $original = $model->getOriginal($name);
                } catch (\Throwable $e) {
                    $original = $model->getRawOriginal($name);
                }
                $dirty[] = ['name' => $name, 'original' => self::node($original, $depth + 1, $limits)];
            }
            $relations = [];
            foreach ($model->getRelations() as $name => $related) {
                $relations[$name] = ['name' => $name, 'loaded' => true, 'v' => self::node($related, $depth + 1, $limits)];
            }
            foreach (self::declaredRelations($model) as $name) {
                if (!isset($relations[$name])) {
                    $relations[$name] = ['name' => $name, 'loaded' => false];
                }
            }
            $keyName = $model->getKeyName();
            $castNames = [];
            foreach ($casts as $attribute => $cast) {
                $castNames[$attribute] = is_string($cast) ? $cast : (is_object($cast) ? get_class($cast) : json_encode($cast));
            }
            return [
                't' => 'model',
                'class' => get_class($model),
                'id' => $id,
                'table' => $model->getTable(),
                'key' => $keyName ? ['name' => $keyName, 'value' => self::scalar($model->getKey())] : null,
                'exists' => (bool) $model->exists,
                'attributes' => $attributes,
                'casts' => (object) $castNames,
                'dirty' => $dirty,
                'relations' => array_values($relations)
            ];
        }

        /** getDirty() casts to compare; a cast that throws falls back to comparing raw values. */
        private static function dirtyNames($model)
        {
            try {
                return array_keys($model->getDirty());
            } catch (\Throwable $e) {
                $names = [];
                $original = $model->getRawOriginal();
                foreach ($model->getAttributes() as $name => $value) {
                    if (!array_key_exists($name, $original) || $original[$name] !== $value) {
                        $names[] = $name;
                    }
                }
                return $names;
            }
        }

        /**
         * Relation methods the model class itself declares with a Relation return
         * type and no required parameters. Never called: calling would query.
         */
        private static function declaredRelations($model)
        {
            $names = [];
            $class = new \ReflectionClass($model);
            foreach ($class->getMethods(\ReflectionMethod::IS_PUBLIC) as $method) {
                // Relations declared on the project's own base models count; Eloquent's helpers (morphTo…) do not
                if (strpos($method->class, 'Illuminate\\') === 0 || $method->isStatic() || $method->getNumberOfRequiredParameters() > 0) {
                    continue;
                }
                $type = $method->getReturnType();
                if (!$type instanceof \ReflectionNamedType || $type->isBuiltin()) {
                    continue;
                }
                if (is_a($type->getName(), \Illuminate\Database\Eloquent\Relations\Relation::class, true)) {
                    $names[] = $method->getName();
                }
            }
            sort($names);
            return $names;
        }

        private static function collectionNode($collection, $id, $depth, array $limits)
        {
            $count = $collection->count();
            $items = [];
            $i = 0;
            $modelClass = null;
            $allModels = $count > 0;
            foreach ($collection as $k => $v) {
                if ($i++ >= $limits['items']) {
                    break;
                }
                if ($v instanceof \Illuminate\Database\Eloquent\Model) {
                    $modelClass = $modelClass ?? get_class($v);
                    if (get_class($v) !== $modelClass) {
                        $allModels = false;
                    }
                } else {
                    $allModels = false;
                }
                $items[] = ['k' => $k, 'v' => self::node($v, $depth + 1, $limits)];
            }
            $node = ['t' => 'collection', 'class' => get_class($collection), 'id' => $id, 'items' => $items, 'count' => $count, 'model' => $allModels ? $modelClass : null];
            if ($count > $limits['items']) {
                $node['cut'] = true;
            }
            return $node;
        }

        // ---- exceptions -------------------------------------------------------

        public static function describeException(\Throwable $e)
        {
            $frames = [self::frame($e->getFile(), $e->getLine(), null)];
            foreach ($e->getTrace() as $trace) {
                $call = isset($trace['function']) ? ($trace['class'] ?? '') . ($trace['type'] ?? '') . $trace['function'] . '()' : null;
                $frame = self::frame($trace['file'] ?? '', $trace['line'] ?? 0, $call);
                if ($frame['file'] === 'laradebug runner') {
                    break; // below this is the runner and the psysh bootstrap, never the user's concern
                }
                $frames[] = $frame;
            }
            $line = null;
            foreach ($frames as $frame) {
                if ($frame['isUser']) {
                    $line = $frame['line'];
                    break;
                }
            }
            $previous = $e->getPrevious();
            return [
                'type' => 'exception',
                'class' => get_class($e),
                'message' => $e->getMessage(),
                'line' => $line,
                'frames' => $frames,
                'previous' => $previous ? ['class' => get_class($previous), 'message' => $previous->getMessage()] : null
            ];
        }

        /**
         * The user's code is eval'd inside the runner, which psysh eval's in
         * turn, so a user frame's file ends in "eval()'d code" twice; a runner
         * frame once; a real file not at all.
         */
        private static function frame($file, $line, $call)
        {
            $file = (string) $file;
            $depth = substr_count($file, "eval()'d code");
            if ($depth >= 2) {
                return ['file' => 'your code', 'line' => (int) $line, 'call' => $call, 'isVendor' => false, 'isUser' => true];
            }
            if ($depth === 1 || $file === '') {
                return ['file' => 'laradebug runner', 'line' => (int) $line, 'call' => $call, 'isVendor' => true, 'isUser' => false];
            }
            $isVendor = strpos($file, DIRECTORY_SEPARATOR . 'vendor' . DIRECTORY_SEPARATOR) !== false;
            return ['file' => $file, 'line' => (int) $line, 'call' => $call, 'isVendor' => $isVendor, 'isUser' => false];
        }
    }
}

LaradebugRunner::main('__LD_CODE__', '__LD_OPTIONS__');
