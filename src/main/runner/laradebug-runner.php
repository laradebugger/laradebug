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

        /** @var array */
        public static $options = [];
        /** @var bool */
        public static $ended = false;
        /** @var array<int, array> pending HTTP requests keyed by spl_object_id of the request */
        public static $requests = [];
        /** @var array<int, float> */
        public static $requestStart = [];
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
                'isUser' => $frame['isUser']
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
            echo "\n", self::RS, 'LD ', $json, "\n";
        }

        /** Called from the rewritten code around every top-level expression statement. */
        public static function show($index, $label, $line, $value)
        {
            self::emit(['type' => 'block', 'index' => $index, 'label' => $label, 'line' => $line, 'dump' => self::dumpToString($value)]);
            return $value;
        }

        private static function dumpToString($value)
        {
            if (self::$dumper === null) {
                self::$cloner = new \Symfony\Component\VarDumper\Cloner\VarCloner();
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
                if ($statement instanceof \PhpParser\Node\Stmt\Return_ && $statement->expr !== null) {
                    // `return $x;` shows $x in every mode, and still ends the run
                    $expr = $statement->expr;
                } elseif ($statement instanceof \PhpParser\Node\Stmt\Expression && !$explicit) {
                    $expr = $statement->expr;
                    if (self::isOutputExpression($expr)) {
                        continue;
                    }
                } else {
                    continue;
                }
                $index++;
                $start = $expr->getStartFilePos();
                $end = $expr->getEndFilePos();
                $text = substr($source, $start, $end - $start + 1);
                $label = preg_replace('/\s+/', ' ', trim($text));
                if (mb_strlen($label) > self::LABEL_LENGTH) {
                    $label = mb_substr($label, 0, self::LABEL_LENGTH) . '…';
                }
                $edits[] = [$start, '\\LaradebugRunner::show(' . $index . ', ' . var_export($label, true) . ', ' . $expr->getStartLine() . ', '];
                $edits[] = [$end + 1, ')'];
            }

            // Apply from the end so earlier offsets stay valid
            usort($edits, function ($a, $b) {
                return $b[0] <=> $a[0];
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
                        'connection' => $event->connectionName
                    ]);
                });
            }
            if (!empty(self::$options['captureHttp'])) {
                \Illuminate\Support\Facades\Event::listen(\Illuminate\Http\Client\Events\RequestSending::class, function ($event) {
                    $id = spl_object_id($event->request);
                    self::$requestStart[$id] = microtime(true);
                    self::$requests[$id] = [
                        'id' => uniqid('http_'),
                        'timestamp' => date('c'),
                        'method' => $event->request->method(),
                        'url' => $event->request->url(),
                        'requestHeaders' => $event->request->headers(),
                        'requestBody' => $event->request->body(),
                        'statusCode' => null,
                        'responseHeaders' => [],
                        'responseBody' => null,
                        'duration' => null,
                        'error' => null
                    ];
                });
                \Illuminate\Support\Facades\Event::listen(\Illuminate\Http\Client\Events\ResponseReceived::class, function ($event) {
                    $id = spl_object_id($event->request);
                    if (!isset(self::$requests[$id])) {
                        return;
                    }
                    $request = self::$requests[$id];
                    $request['statusCode'] = $event->response->status();
                    $request['responseHeaders'] = $event->response->headers();
                    $request['responseBody'] = $event->response->body();
                    $request['duration'] = (int) round((microtime(true) - self::$requestStart[$id]) * 1000);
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
