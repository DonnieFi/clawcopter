"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TelemetryWorkerClient = exports.AdapterError = exports.MAX_RESPONSE_BYTES = exports.MAX_FRAME_BYTES = exports.IPC_VERSION = void 0;
const node_child_process_1 = require("node:child_process");
exports.IPC_VERSION = 1;
exports.MAX_FRAME_BYTES = 65_536;
exports.MAX_RESPONSE_BYTES = 65_536;
const MAX_STDERR_BYTES = 4_096;
class AdapterError extends Error {
    code;
    workerCode;
    constructor(code, message, workerCode) {
        super(message);
        this.name = 'AdapterError';
        this.code = code;
        this.workerCode = workerCode;
    }
}
exports.AdapterError = AdapterError;
function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function defaultNow() {
    if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
        return performance.now();
    }
    return Date.now();
}
function errorMessage(error) {
    if (error instanceof Error)
        return error.message;
    if (isPlainObject(error) && typeof error.message === 'string')
        return error.message;
    return String(error);
}
/**
 * Thin local NDJSON stdio client for the Rust telemetry worker.
 *
 * Boundaries:
 *  - one explicitly configured executable path, spawned without a shell and
 *    with an empty environment so no host credentials or tokens are inherited;
 *  - one request in flight, no queue, no retry, no replay;
 *  - finite wall-clock deadline per request; on timeout the worker is killed
 *    and any late bytes are discarded;
 *  - every failure is returned to the caller as a visible AdapterError;
 *  - the worker never receives a node id, node command, network setting or
 *    credential: only versioned telemetry request frames.
 */
class TelemetryWorkerClient {
    timeoutMs;
    workerPath;
    now;
    child = null;
    starting = null;
    pending = null;
    nextId = 0;
    stdoutBuffer = '';
    stderrTail = '';
    constructor(options = {}) {
        const configuredPath = typeof options.workerPath === 'string' ? options.workerPath.trim() : '';
        this.workerPath = configuredPath;
        this.timeoutMs =
            typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
                ? options.timeoutMs
                : 1_000;
        this.now = typeof options.now === 'function' ? options.now : defaultNow;
    }
    get configured() {
        return this.workerPath.length > 0;
    }
    get stderr() {
        return this.stderrTail;
    }
    currentTimeMs() {
        const value = this.now();
        return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    }
    /** Spawn the configured worker if needed and resolve once exec succeeded. */
    async ensureAvailable() {
        if (!this.workerPath) {
            throw new AdapterError('WORKER_UNAVAILABLE', 'clawcopter.workerPath is not configured');
        }
        if (this.child)
            return;
        if (this.starting)
            return this.starting;
        const start = new Promise((resolve, reject) => {
            let settled = false;
            let handle;
            try {
                handle = (0, node_child_process_1.spawn)(this.workerPath, [], { stdio: ['pipe', 'pipe', 'pipe'], env: {}, shell: false });
            }
            catch (error) {
                reject(new AdapterError('WORKER_UNAVAILABLE', `telemetry worker failed to start: ${errorMessage(error)}`));
                return;
            }
            this.child = handle;
            this.stdoutBuffer = '';
            this.stderrTail = '';
            if (typeof handle.unref === 'function')
                handle.unref();
            if (handle.stdin && typeof handle.stdin.unref === 'function')
                handle.stdin.unref();
            if (handle.stdout && typeof handle.stdout.unref === 'function')
                handle.stdout.unref();
            if (handle.stderr && typeof handle.stderr.unref === 'function')
                handle.stderr.unref();
            const failStart = (code, message) => {
                if (settled)
                    return;
                settled = true;
                if (this.starting === start)
                    this.starting = null;
                if (this.child === handle)
                    this.child = null;
                reject(new AdapterError(code, message));
            };
            handle.on('spawn', () => {
                if (settled)
                    return;
                settled = true;
                if (this.starting === start)
                    this.starting = null;
                resolve();
            });
            handle.on('error', (error) => {
                failStart('WORKER_UNAVAILABLE', `telemetry worker unavailable: ${errorMessage(error)}`);
                this.handleProcessEnded(handle, 'worker failed to start');
            });
            handle.on('exit', (code, signal) => {
                this.handleProcessEnded(handle, `worker exited (code ${String(code)}, signal ${String(signal)})`);
                failStart('WORKER_UNAVAILABLE', `telemetry worker exited during startup (code ${String(code)}, signal ${String(signal)})`);
            });
            handle.on('close', (code, signal) => {
                this.handleProcessEnded(handle, `worker closed (code ${String(code)}, signal ${String(signal)})`);
            });
            if (handle.stdout) {
                handle.stdout.on('data', (chunk) => {
                    if (this.child !== handle)
                        return; // discard bytes from an abandoned worker
                    const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
                    this.onStdoutData(handle, text);
                });
            }
            if (handle.stderr) {
                handle.stderr.on('data', (chunk) => {
                    if (this.child !== handle)
                        return;
                    const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
                    this.stderrTail = (this.stderrTail + text).slice(-MAX_STDERR_BYTES);
                });
            }
            if (handle.stdin) {
                handle.stdin.on('error', () => {
                    this.handleProcessEnded(handle, 'worker stdin closed');
                });
            }
        });
        this.starting = start;
        try {
            await start;
        }
        catch (error) {
            if (this.starting === start)
                this.starting = null;
            throw error;
        }
    }
    /**
     * Send exactly one bounded v1 request and wait for its matching response.
     * Concurrent callers get WORKER_BUSY rather than queueing.
     */
    async request(op, params, options = {}) {
        if (!this.workerPath) {
            throw new AdapterError('WORKER_UNAVAILABLE', 'clawcopter.workerPath is not configured');
        }
        const busyBefore = this.pending;
        if (busyBefore) {
            throw new AdapterError('WORKER_BUSY', `telemetry worker already has request ${busyBefore.id} in flight`);
        }
        await this.ensureAvailable();
        const busyAfter = this.pending;
        if (busyAfter) {
            throw new AdapterError('WORKER_BUSY', `telemetry worker already has request ${busyAfter.id} in flight`);
        }
        const handle = this.child;
        if (!handle || !handle.stdin) {
            throw new AdapterError('WORKER_UNAVAILABLE', 'telemetry worker is not running');
        }
        const timeoutMs = typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
            ? options.timeoutMs
            : this.timeoutMs;
        const nowMs = typeof options.nowMs === 'number' && Number.isFinite(options.nowMs)
            ? Math.max(0, Math.floor(options.nowMs))
            : this.currentTimeMs();
        const id = `adapter-${++this.nextId}`;
        const frame = JSON.stringify({
            v: exports.IPC_VERSION,
            id,
            op,
            nowMs,
            deadlineMonotonicMs: nowMs + timeoutMs,
            params,
        });
        if (Buffer.byteLength(frame, 'utf8') > exports.MAX_FRAME_BYTES) {
            throw new AdapterError('WORKER_PROTOCOL_ERROR', `request frame for ${op} exceeds ${exports.MAX_FRAME_BYTES} bytes`);
        }
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                if (!this.pending || this.pending.id !== id)
                    return;
                this.pending = null;
                this.killWorker();
                reject(new AdapterError('WORKER_TIMEOUT', `telemetry worker ${op} request ${id} timed out after ${timeoutMs}ms; worker abandoned without retry`));
            }, timeoutMs);
            this.pending = { id, resolve, reject, timer };
            try {
                handle.stdin?.write(`${frame}\n`);
            }
            catch (error) {
                this.failPending(new AdapterError('WORKER_CRASHED', `telemetry worker write failed: ${errorMessage(error)}`));
                this.killWorker();
            }
        });
    }
    /** Stop the worker process and abandon any in-flight request without retry. */
    close() {
        if (this.pending) {
            this.failPending(new AdapterError('WORKER_CRASHED', 'telemetry worker client closed'));
        }
        this.killWorker();
    }
    failPending(error) {
        const pending = this.pending;
        if (!pending)
            return;
        this.pending = null;
        clearTimeout(pending.timer);
        pending.reject(error);
    }
    killWorker() {
        const handle = this.child;
        this.child = null;
        this.starting = null;
        this.stdoutBuffer = '';
        if (!handle)
            return;
        try {
            if (handle.stdin) {
                handle.stdin.destroy();
            }
            if (handle.stdout)
                handle.stdout.destroy();
            if (handle.stderr)
                handle.stderr.destroy();
            handle.kill('SIGKILL');
        }
        catch {
            // The worker is already gone; failure is already reported to the caller.
        }
        if (typeof handle.unref === 'function')
            handle.unref();
    }
    handleProcessEnded(handle, reason) {
        if (this.child === handle) {
            this.child = null;
            this.starting = null;
            this.stdoutBuffer = '';
        }
        if (this.pending) {
            const stderr = this.stderrTail.trim();
            const suffix = stderr ? `: ${stderr.slice(-512)}` : '';
            this.failPending(new AdapterError('WORKER_CRASHED', `telemetry worker failed: ${reason}${suffix}`));
        }
    }
    onStdoutData(handle, text) {
        if (this.child !== handle)
            return;
        this.stdoutBuffer += text;
        if (Buffer.byteLength(this.stdoutBuffer, 'utf8') > exports.MAX_RESPONSE_BYTES + 2) {
            this.failPending(new AdapterError('WORKER_PROTOCOL_ERROR', `telemetry worker response exceeds ${exports.MAX_RESPONSE_BYTES} bytes`));
            this.killWorker();
            return;
        }
        for (;;) {
            const newlineIndex = this.stdoutBuffer.indexOf('\n');
            if (newlineIndex === -1)
                return;
            const line = this.stdoutBuffer.slice(0, newlineIndex);
            this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1);
            if (line.length === 0)
                continue;
            this.onResponseLine(handle, line);
            if (this.child !== handle)
                return;
        }
    }
    onResponseLine(handle, line) {
        const pending = this.pending;
        if (!pending)
            return; // late or unsolicited bytes are discarded
        let parsed;
        try {
            parsed = JSON.parse(line);
        }
        catch {
            this.failPending(new AdapterError('WORKER_PROTOCOL_ERROR', 'telemetry worker wrote malformed JSON'));
            this.killWorker();
            return;
        }
        if (!isPlainObject(parsed)) {
            this.failPending(new AdapterError('WORKER_PROTOCOL_ERROR', 'telemetry worker response is not a JSON object'));
            this.killWorker();
            return;
        }
        if (parsed.v !== exports.IPC_VERSION) {
            this.failPending(new AdapterError('WORKER_VERSION_MISMATCH', `telemetry worker protocol version ${String(parsed.v)} does not match required v${exports.IPC_VERSION}`));
            this.killWorker();
            return;
        }
        if (parsed.id !== pending.id) {
            this.failPending(new AdapterError('WORKER_PROTOCOL_ERROR', `telemetry worker response id ${String(parsed.id)} does not match request ${pending.id}`));
            this.killWorker();
            return;
        }
        if (parsed.ok === true) {
            if (!('result' in parsed)) {
                this.failPending(new AdapterError('WORKER_PROTOCOL_ERROR', 'telemetry worker response is missing result'));
                this.killWorker();
                return;
            }
            const value = parsed.result;
            this.succeedPending(value);
            return;
        }
        if (parsed.ok === false) {
            const error = isPlainObject(parsed.error) ? parsed.error : {};
            const workerCode = typeof error.code === 'string' ? error.code : 'WORKER_ERROR';
            const message = typeof error.message === 'string' ? error.message : 'telemetry worker rejected request';
            if (workerCode === 'UNSUPPORTED_PROTOCOL') {
                this.failPending(new AdapterError('WORKER_VERSION_MISMATCH', message, workerCode));
                this.killWorker();
                return;
            }
            const mappedCode = workerCode === 'DEADLINE_EXCEEDED'
                ? 'WORKER_DEADLINE_EXCEEDED'
                : workerCode === 'FRAME_TOO_LARGE' || workerCode === 'RESPONSE_TOO_LARGE' || workerCode === 'MALFORMED_REQUEST'
                    ? 'WORKER_PROTOCOL_ERROR'
                    : 'WORKER_REJECTED';
            this.failPending(new AdapterError(mappedCode, message, workerCode));
            return;
        }
        this.failPending(new AdapterError('WORKER_PROTOCOL_ERROR', 'telemetry worker response has invalid ok field'));
        this.killWorker();
    }
    succeedPending(value) {
        const pending = this.pending;
        if (!pending)
            return;
        this.pending = null;
        clearTimeout(pending.timer);
        pending.resolve(value);
    }
}
exports.TelemetryWorkerClient = TelemetryWorkerClient;
