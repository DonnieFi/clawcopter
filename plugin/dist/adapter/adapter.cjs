"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LIVE_COMMANDS = exports.ACTION_TO_COMMAND = exports.REQUEST_TIMEOUT_MS = exports.POLL_INTERVAL_MS = exports.FRESHNESS_TTL_MS = exports.DEFAULT_WORKER_TIMEOUT_MS = exports.DEFAULT_NODE_TIMEOUT_MS = void 0;
exports.createTypeScriptAdapter = createTypeScriptAdapter;
exports.registerTypeScriptAdapter = registerTypeScriptAdapter;
const worker_client_cjs_1 = require("./worker-client.cjs");
// Shared with the default JavaScript path. The relative path resolves from
// the generated dist/adapter output back to plugin/src.
const inspectionDelivery = require('../../src/inspection-delivery.cjs');
exports.DEFAULT_NODE_TIMEOUT_MS = 3_000;
exports.DEFAULT_WORKER_TIMEOUT_MS = 1_000;
exports.FRESHNESS_TTL_MS = 2_000;
exports.POLL_INTERVAL_MS = 1_000;
exports.REQUEST_TIMEOUT_MS = 3_000;
exports.ACTION_TO_COMMAND = Object.freeze({
    info: 'device.info',
    status: 'device.status',
    wifi: 'wifi.status',
    diagnostics: 'clawcopter.diagnostics',
    estimator: 'clawcopter.estimator',
});
const ALLOWED_COMMANDS = new Set(Object.values(exports.ACTION_TO_COMMAND));
exports.LIVE_COMMANDS = Object.freeze([
    'device.info',
    'device.status',
    'wifi.status',
    'clawcopter.estimator',
    'clawcopter.diagnostics',
]);
const TELEMETRY_FIELDS = Object.freeze([
    ['info', 'device.info'],
    ['status', 'device.status'],
    ['wifi', 'wifi.status'],
    ['estimator', 'clawcopter.estimator'],
    ['diagnostics', 'clawcopter.diagnostics'],
]);
const REDACTED = '[redacted]';
const SENSITIVE_KEY = /^(?:password|passwd|passphrase|secret|token|access[_-]?token|refresh[_-]?token|api[_-]?key|private[_-]?key|credential|credentials|authorization|cookie|ssid|bssid|mac|mac[_-]?address|macaddress|ip|ipv4|ipv6|ip[_-]?address|netmask|gateway|gateway[_-]?auth|gatewayauth|serial|serial[_-]?number|serialnumber|device[_-]?token|devicetoken|setup[_-]?code|setupcode|qr[_-]?data[_-]?url|qrdataurl)$/i;
function failure(code, message) {
    return { ok: false, error: { code, message } };
}
function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function errorMessage(error) {
    if (error instanceof Error)
        return error.message;
    if (isPlainObject(error) && typeof error.message === 'string')
        return error.message;
    return String(error);
}
function asErrorCode(error, fallback) {
    if (error instanceof worker_client_cjs_1.AdapterError)
        return error.code;
    if (isPlainObject(error) && typeof error.code === 'string')
        return error.code;
    return fallback;
}
function firmwareErrorCode(error) {
    if (isPlainObject(error) && typeof error.code === 'string') {
        if (['INVALID_PARAMS', 'UNSUPPORTED_COMMAND', 'INTERNAL', 'INVALID_REQUEST'].includes(error.code)) {
            return error.code;
        }
    }
    return 'NODE_ERROR';
}
function isOfflineError(error) {
    if (!isPlainObject(error))
        return false;
    const code = typeof error.code === 'string' ? error.code : '';
    if (['UNAVAILABLE', 'OFFLINE', 'NOT_CONNECTED', 'DISCONNECTED'].includes(code))
        return true;
    const message = typeof error.message === 'string' ? error.message : '';
    return /offline|not connected|unavailable|disconnected/i.test(message);
}
function decodeInvokeResult(result, expectedCommand, nodeId) {
    if (!isPlainObject(result)) {
        throw new worker_client_cjs_1.AdapterError('INVALID_RESPONSE', `${expectedCommand} returned no response envelope`);
    }
    if (result.ok === false) {
        const detail = isPlainObject(result.error) && typeof result.error.message === 'string'
            ? result.error.message
            : 'node command failed';
        const code = firmwareErrorCode(result.error);
        throw new worker_client_cjs_1.AdapterError(code, `${expectedCommand} failed: ${detail}`);
    }
    if (result.nodeId !== nodeId) {
        throw new worker_client_cjs_1.AdapterError('INVALID_RESPONSE', `${expectedCommand} response was not from configured node ${nodeId}`);
    }
    if (result.command !== expectedCommand) {
        throw new worker_client_cjs_1.AdapterError('INVALID_RESPONSE', `${expectedCommand} response was for unexpected command ${String(result.command)}`);
    }
    if (typeof result.payloadJSON === 'string') {
        let parsed;
        try {
            parsed = JSON.parse(result.payloadJSON);
        }
        catch {
            throw new worker_client_cjs_1.AdapterError('MALFORMED_PAYLOAD', `${expectedCommand} returned malformed payloadJSON`);
        }
        if (!isPlainObject(parsed)) {
            throw new worker_client_cjs_1.AdapterError('MALFORMED_PAYLOAD', `${expectedCommand} returned a non-object payload`);
        }
        return parsed;
    }
    if (result.payloadJSON !== undefined && result.payloadJSON !== null) {
        throw new worker_client_cjs_1.AdapterError('MALFORMED_PAYLOAD', `${expectedCommand} returned a non-string payloadJSON`);
    }
    if (result.payload === undefined || result.payload === null) {
        throw new worker_client_cjs_1.AdapterError('INVALID_RESPONSE', `${expectedCommand} returned no payload`);
    }
    if (!isPlainObject(result.payload)) {
        throw new worker_client_cjs_1.AdapterError('MALFORMED_PAYLOAD', `${expectedCommand} returned a non-object payload`);
    }
    return result.payload;
}
async function invokeNodeOnce(runtime, request) {
    if (!runtime || !runtime.nodes || typeof runtime.nodes.invoke !== 'function') {
        throw new worker_client_cjs_1.AdapterError('OFFLINE', 'OpenClaw plugin runtime nodes.invoke is unavailable; command was not queued');
    }
    const controller = new AbortController();
    const callSignal = request.callSignal;
    if (callSignal) {
        if (callSignal.aborted) {
            controller.abort(callSignal.reason);
        }
        else {
            callSignal.addEventListener('abort', () => controller.abort(callSignal.reason), { once: true });
        }
    }
    let timer = null;
    const timeout = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
            const error = new worker_client_cjs_1.AdapterError('REQUEST_TIMEOUT', `node command timed out after ${request.timeoutMs}ms`);
            controller.abort(error);
            reject(error);
        }, request.timeoutMs);
    });
    try {
        const invoke = runtime.nodes.invoke;
        return await Promise.race([
            invoke.call(runtime.nodes, {
                nodeId: request.nodeId,
                command: request.command,
                params: {},
                timeoutMs: request.timeoutMs,
                signal: controller.signal,
            }),
            timeout,
        ]);
    }
    catch (error) {
        if (error instanceof worker_client_cjs_1.AdapterError)
            throw error;
        if (isPlainObject(error) && typeof error.bridgeCode === 'string') {
            throw new worker_client_cjs_1.AdapterError(error.bridgeCode, errorMessage(error));
        }
        if (controller.signal.aborted && controller.signal.reason instanceof worker_client_cjs_1.AdapterError) {
            throw controller.signal.reason;
        }
        const message = errorMessage(error);
        if (isOfflineError(error)) {
            throw new worker_client_cjs_1.AdapterError('OFFLINE', `${request.command} failed: ${message}`);
        }
        throw new worker_client_cjs_1.AdapterError('NODE_ERROR', `${request.command} failed: ${message}`);
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
function redactSensitive(value, seen = new Set()) {
    if (Array.isArray(value)) {
        if (seen.has(value))
            return null;
        seen.add(value);
        return value.map((item) => redactSensitive(item, seen));
    }
    if (isPlainObject(value)) {
        if (seen.has(value))
            return null;
        seen.add(value);
        const output = {};
        for (const [key, item] of Object.entries(value)) {
            // Diagnostics reports a connection flag; Wi-Fi reports a private address under the same key.
            const connectionFlag = key === 'gateway' && typeof item === 'boolean';
            output[key] = !connectionFlag && SENSITIVE_KEY.test(key) ? REDACTED : redactSensitive(item, seen);
        }
        return output;
    }
    return value;
}
class WorkerTelemetryStore {
    client;
    linkReady = false;
    constructor(client) {
        this.client = client;
    }
    isLinkReady() {
        return this.linkReady;
    }
    async setLinkReady(ready) {
        const value = ready === true;
        const result = await this.client.request('setLinkReady', { ready: value }, { nowMs: this.client.currentTimeMs() });
        if (!isPlainObject(result) || typeof result.linkReady !== 'boolean') {
            throw new worker_client_cjs_1.AdapterError('WORKER_PROTOCOL_ERROR', 'setLinkReady returned an invalid result');
        }
        this.linkReady = result.linkReady;
        return result.linkReady;
    }
    async record(command, payload) {
        const result = await this.client.request('record', { command, payload }, { nowMs: this.client.currentTimeMs() });
        if (!isPlainObject(result) || typeof result.accepted !== 'boolean') {
            throw new worker_client_cjs_1.AdapterError('WORKER_PROTOCOL_ERROR', 'record returned an invalid result');
        }
        return result.accepted;
    }
    async recordError(command, code) {
        const params = { command };
        if (typeof code === 'string' && code.length > 0)
            params.code = code;
        const result = await this.client.request('recordError', params, { nowMs: this.client.currentTimeMs() });
        return isPlainObject(result) && typeof result.lastError === 'string' ? result.lastError : null;
    }
    async lastError(command) {
        const result = await this.client.request('lastError', { command }, { nowMs: this.client.currentTimeMs() });
        return isPlainObject(result) && typeof result.lastError === 'string' ? result.lastError : null;
    }
    async getPayload(command) {
        const result = await this.client.request('getPayload', { command }, { nowMs: this.client.currentTimeMs() });
        if (!isPlainObject(result) || !('payload' in result)) {
            throw new worker_client_cjs_1.AdapterError('WORKER_PROTOCOL_ERROR', 'getPayload returned an invalid result');
        }
        return result.payload === undefined ? null : result.payload;
    }
    async freshness(command, options = {}) {
        const params = { command };
        if (typeof options.linkIsReady === 'boolean')
            params.linkIsReady = options.linkIsReady;
        const result = await this.client.request('freshness', params, {
            nowMs: options.nowMonotonicMs ?? this.client.currentTimeMs(),
        });
        if (!isPlainObject(result)) {
            throw new worker_client_cjs_1.AdapterError('WORKER_PROTOCOL_ERROR', 'freshness returned an invalid result');
        }
        return result;
    }
    async simulationFreshness(command, options = {}) {
        const params = { command };
        if (typeof options.linkIsReady === 'boolean')
            params.linkIsReady = options.linkIsReady;
        const result = await this.client.request('simulationFreshness', params, {
            nowMs: options.nowMonotonicMs ?? this.client.currentTimeMs(),
        });
        if (!isPlainObject(result)) {
            throw new worker_client_cjs_1.AdapterError('WORKER_PROTOCOL_ERROR', 'simulationFreshness returned an invalid result');
        }
        return result;
    }
}
class TypeScriptPoller {
    execute;
    store;
    commands;
    intervalMs;
    requestTimeoutMs;
    now;
    running = false;
    timer = null;
    inFlight = null;
    constructor(options) {
        this.execute = options.execute;
        this.store = options.store;
        this.commands = options.commands;
        this.intervalMs = options.intervalMs;
        this.requestTimeoutMs = options.requestTimeoutMs;
        this.now = options.now;
    }
    async runCycle() {
        const results = [];
        for (const command of this.commands) {
            const result = await this.execute(command, {}, { timeoutMs: this.requestTimeoutMs, record: true });
            results.push(result);
            if (!result.ok) {
                try {
                    await this.store.recordError(command, result.error.code);
                }
                catch {
                    // Worker failure is already carried in result.error; the cycle and
                    // gateway handler surface it visibly without retrying the node call.
                }
            }
        }
        const online = results.some((result) => result.ok);
        try {
            await this.store.setLinkReady(online);
        }
        catch {
            // The next gateway read surfaces an unavailable worker as a failure.
        }
        return { online, results };
    }
    pollOnce() {
        if (this.inFlight)
            return this.inFlight;
        this.inFlight = this.runCycle().finally(() => {
            this.inFlight = null;
        });
        return this.inFlight;
    }
    scheduleNext(delayMs) {
        if (!this.running)
            return;
        this.timer = setTimeout(() => {
            void this.tick();
        }, Math.max(0, delayMs));
        if (this.timer && typeof this.timer.unref === 'function')
            this.timer.unref();
    }
    async tick() {
        if (!this.running)
            return;
        const startedAt = this.now();
        try {
            await this.pollOnce();
        }
        catch {
            // Unexpected failures are isolated in per-command results; keep the
            // non-overlapping scheduler alive.
        }
        if (!this.running)
            return;
        const elapsed = Math.max(0, this.now() - startedAt);
        this.scheduleNext(this.intervalMs - elapsed);
    }
    start() {
        if (this.running)
            return;
        this.running = true;
        void this.tick();
    }
    stop() {
        this.running = false;
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
    }
    isRunning() {
        return this.running;
    }
    isPolling() {
        return this.inFlight !== null;
    }
}
function boundedPositive(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}
function createTypeScriptAdapter(api, options = {}) {
    const config = isPlainObject(api.pluginConfig) ? api.pluginConfig : {};
    const configuredDeviceId = typeof config.deviceId === 'string' ? config.deviceId : options.deviceId;
    const nodeId = typeof configuredDeviceId === 'string' ? configuredDeviceId.trim() : '';
    const configuredWorkerPath = typeof config.workerPath === 'string' ? config.workerPath : options.workerPath;
    const workerPath = typeof configuredWorkerPath === 'string' ? configuredWorkerPath.trim() : '';
    const workerTimeoutMs = boundedPositive(config.workerTimeoutMs ?? options.workerTimeoutMs, exports.DEFAULT_WORKER_TIMEOUT_MS);
    const nodeTimeoutMs = boundedPositive(options.timeoutMs, exports.DEFAULT_NODE_TIMEOUT_MS);
    const clock = typeof options.now === 'function' ? options.now : () => Date.now();
    const client = new worker_client_cjs_1.TelemetryWorkerClient({ workerPath, timeoutMs: workerTimeoutMs, now: clock });
    const store = new WorkerTelemetryStore(client);
    const seenRequestIds = new Set();
    const runtime = api.runtime;
    const executeCommand = async (command, params = {}, commandOptions = {}) => {
        if (!ALLOWED_COMMANDS.has(command)) {
            return failure('UNSUPPORTED_COMMAND', `command is not in the read-only firmware allowlist: ${String(command)}`);
        }
        if (!isPlainObject(params) || Object.keys(params).length !== 0) {
            return failure('INVALID_PARAMS', `${command} accepts only {}`);
        }
        if (!nodeId) {
            return failure('CONFIGURATION_REQUIRED', 'clawcopter.deviceId must be configured; no fallback node is selected');
        }
        if (!runtime || !runtime.nodes || typeof runtime.nodes.invoke !== 'function') {
            return failure('OFFLINE', 'no paired node transport is available; command was not queued');
        }
        const requestId = commandOptions.requestId;
        if (requestId !== undefined && requestId !== null) {
            if (typeof requestId !== 'string' || requestId.length === 0) {
                return failure('INVALID_REQUEST', `${command} request id must be a non-empty string`);
            }
            if (seenRequestIds.has(requestId)) {
                return failure('DUPLICATE_RESULT', `${command} request ${requestId} was already completed or expired`);
            }
            // Remember submission, not completion: an expired or failed request id
            // must never be retransmitted.
            seenRequestIds.add(requestId);
        }
        // Fail visibly before any node invocation if the local telemetry worker
        // cannot be started. This guarantees worker absence cannot trigger a node
        // command or a retry/fallback invoke.
        try {
            await client.ensureAvailable();
        }
        catch (error) {
            return failure(asErrorCode(error, 'WORKER_UNAVAILABLE'), `${command} failed: ${errorMessage(error)}`);
        }
        const effectiveTimeoutMs = boundedPositive(commandOptions.timeoutMs, nodeTimeoutMs);
        try {
            const raw = await invokeNodeOnce(runtime, {
                nodeId,
                command,
                timeoutMs: effectiveTimeoutMs,
                callSignal: commandOptions.signal,
            });
            const payload = decodeInvokeResult(raw, command, nodeId);
            if (commandOptions.record === true) {
                const result = await client.request('record', { command, payload }, { nowMs: client.currentTimeMs() });
                if (!isPlainObject(result) || result.accepted !== true) {
                    const code = isPlainObject(result) && typeof result.lastError === 'string' && result.lastError.length > 0
                        ? result.lastError
                        : 'MALFORMED_PAYLOAD';
                    return failure(code, `${command} rejected by telemetry worker: ${code}`);
                }
            }
            else {
                const result = await client.request('validatePayload', { command, payload }, { nowMs: client.currentTimeMs() });
                if (!isPlainObject(result) || typeof result.valid !== 'boolean') {
                    throw new worker_client_cjs_1.AdapterError('WORKER_PROTOCOL_ERROR', 'validatePayload returned an invalid result');
                }
                if (!result.valid) {
                    const detail = isPlainObject(result.error) ? result.error : {};
                    const code = typeof detail.code === 'string' ? detail.code : 'MALFORMED_PAYLOAD';
                    const message = typeof detail.message === 'string' ? detail.message : 'payload rejected';
                    return failure(code, `${command} rejected: ${message}`);
                }
            }
            return {
                ok: true,
                command,
                deviceId: nodeId,
                receivedAt: new Date().toISOString(),
                data: payload,
            };
        }
        catch (error) {
            return failure(asErrorCode(error, 'TRANSPORT_ERROR'), `${command} failed: ${errorMessage(error)}`);
        }
    };
    const poller = new TypeScriptPoller({
        execute: executeCommand,
        store,
        commands: exports.LIVE_COMMANDS,
        intervalMs: exports.POLL_INTERVAL_MS,
        requestTimeoutMs: exports.REQUEST_TIMEOUT_MS,
        now: clock,
    });
    return {
        client,
        store,
        poller,
        executeCommand,
        close() {
            poller.stop();
            client.close();
        },
    };
}
function textResult(value) {
    return {
        isError: Boolean(value && value.ok === false),
        details: value,
        content: [{ type: 'text', text: JSON.stringify(value) }],
    };
}
function registerTypeScriptAdapter(api, options = {}) {
    const adapter = createTypeScriptAdapter(api, options);
    const config = isPlainObject(api.pluginConfig) ? api.pluginConfig : {};
    const configuredDeviceId = typeof config.deviceId === 'string' ? config.deviceId : options.deviceId;
    const nodeId = typeof configuredDeviceId === 'string' ? configuredDeviceId.trim() : '';
    const widgetDescriptor = {
        surface: 'widget',
        id: 'clawcopter-telemetry',
        label: 'ClawCopter telemetry',
        requiredScopes: ['operator.read'],
    };
    if (api.session && api.session.controls && typeof api.session.controls.registerControlUiDescriptor === 'function') {
        api.session.controls.registerControlUiDescriptor(widgetDescriptor);
    }
    else if (typeof api.registerControlUiDescriptor === 'function') {
        api.registerControlUiDescriptor(widgetDescriptor);
    }
    if (typeof api.registerGatewayMethod === 'function') {
        api.registerGatewayMethod('clawcopter.telemetry', async ({ params, respond, assertHandlerCurrent }) => {
            if (!isPlainObject(params) || Object.keys(params).length !== 0) {
                respond(false, undefined, {
                    code: 'INVALID_REQUEST',
                    message: 'clawcopter.telemetry accepts only {}; select the node with pluginConfig.deviceId',
                });
                return;
            }
            if (!nodeId) {
                respond(false, undefined, {
                    code: 'INVALID_REQUEST',
                    message: 'clawcopter.deviceId must be configured; no fallback node is selected',
                });
                return;
            }
            try {
                const cycle = await adapter.poller.pollOnce();
                assertHandlerCurrent?.();
                const workerFailure = cycle.results.find((result) => !result.ok && result.error.code.startsWith('WORKER_'));
                if (workerFailure && !workerFailure.ok) {
                    respond(false, undefined, {
                        code: workerFailure.error.code,
                        message: workerFailure.error.message,
                    });
                    return;
                }
                const linkReady = adapter.store.isLinkReady();
                const payload = { online: linkReady };
                const freshness = {};
                const simulationFreshness = {};
                for (const [field, command] of TELEMETRY_FIELDS) {
                    const snapshot = await adapter.store.getPayload(command);
                    payload[field] = snapshot === null ? null : redactSensitive(snapshot);
                    freshness[field] = await adapter.store.freshness(command, { linkIsReady: linkReady });
                    if (command === 'clawcopter.estimator' || command === 'clawcopter.diagnostics') {
                        simulationFreshness[field] = await adapter.store.simulationFreshness(command, { linkIsReady: linkReady });
                    }
                }
                payload.freshness = freshness;
                payload.simulationFreshness = simulationFreshness;
                respond(true, payload);
            }
            catch (error) {
                respond(false, undefined, {
                    code: asErrorCode(error, 'ERROR'),
                    message: errorMessage(error),
                });
            }
        }, { scope: 'operator.read', profileAccess: 'required' });
        const deliveryClock = typeof options.now === 'function' ? options.now : () => Date.now();
        api.registerGatewayMethod('clawcopter.inspection', inspectionDelivery.createInspectionDeliveryHandler({
            getDeliveryDir: () => config.inspectionDeliveryDir,
            now: deliveryClock,
        }), { scope: 'operator.read', profileAccess: 'required' });
    }
    if (typeof api.registerService === 'function') {
        api.registerService({
            id: 'clawcopter-telemetry-poller',
            start() {
                adapter.poller.start();
            },
            stop() {
                adapter.close();
            },
        });
    }
    if (typeof api.registerTool === 'function') {
        const tool = {
            name: 'clawcopter',
            label: 'ClawCopter Bridge',
            description: 'Read-only telemetry from the explicitly configured ClawCopter node. Actions map to allowlisted firmware ' +
                'read commands: info=device.info, status=device.status, wifi=wifi.status, ' +
                'diagnostics=clawcopter.diagnostics, estimator=clawcopter.estimator. Motion, arming, and motor ' +
                'controls are not available. Commands are attempted once with a bounded timeout and are never queued.',
            parameters: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    action: {
                        type: 'string',
                        enum: Object.keys(exports.ACTION_TO_COMMAND),
                        description: 'Read-only firmware command to request.',
                    },
                },
                required: ['action'],
            },
            execute: async (_toolCallId, params, signal) => {
                const action = isPlainObject(params) && typeof params.action === 'string' ? params.action : '';
                const command = Object.prototype.hasOwnProperty.call(exports.ACTION_TO_COMMAND, action)
                    ? exports.ACTION_TO_COMMAND[action]
                    : undefined;
                if (!command) {
                    return textResult(failure('UNSUPPORTED_ACTION', `action is not exposed by the read-only bridge: ${String(action)}`));
                }
                return textResult(await adapter.executeCommand(command, {}, { signal }));
            },
        };
        api.registerTool(tool, { name: 'clawcopter' });
    }
    return adapter;
}
