import { AdapterError, TelemetryWorkerClient } from './worker-client.cjs';

interface InspectionDeliveryHandlerOptions {
  readonly getDeliveryDir: () => unknown;
  readonly now?: () => number;
}

interface InspectionDeliveryModule {
  readonly createInspectionDeliveryHandler: (
    options: InspectionDeliveryHandlerOptions,
  ) => (args: GatewayHandlerArgs) => Promise<void> | void;
}

// Shared with the default JavaScript path. The relative path resolves from
// the generated dist/adapter output back to plugin/src.
const inspectionDelivery = require('../../src/inspection-delivery.cjs') as InspectionDeliveryModule;

export const DEFAULT_NODE_TIMEOUT_MS = 3_000;
export const DEFAULT_WORKER_TIMEOUT_MS = 1_000;
export const FRESHNESS_TTL_MS = 2_000;
export const POLL_INTERVAL_MS = 1_000;
export const REQUEST_TIMEOUT_MS = 3_000;

export const ACTION_TO_COMMAND: Readonly<Record<string, string>> = Object.freeze({
  info: 'device.info',
  status: 'device.status',
  wifi: 'wifi.status',
  diagnostics: 'clawcopter.diagnostics',
  estimator: 'clawcopter.estimator',
});

const ALLOWED_COMMANDS: ReadonlySet<string> = new Set(Object.values(ACTION_TO_COMMAND));

export const LIVE_COMMANDS: readonly string[] = Object.freeze([
  'device.info',
  'device.status',
  'wifi.status',
  'clawcopter.estimator',
  'clawcopter.diagnostics',
]);

const TELEMETRY_FIELDS: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['info', 'device.info'],
  ['status', 'device.status'],
  ['wifi', 'wifi.status'],
  ['estimator', 'clawcopter.estimator'],
  ['diagnostics', 'clawcopter.diagnostics'],
]);

const REDACTED = '[redacted]';
const SENSITIVE_KEY =
  /^(?:password|passwd|passphrase|secret|token|access[_-]?token|refresh[_-]?token|api[_-]?key|private[_-]?key|credential|credentials|authorization|cookie|ssid|bssid|mac|mac[_-]?address|macaddress|ip|ipv4|ipv6|ip[_-]?address|netmask|gateway|gateway[_-]?auth|gatewayauth|serial|serial[_-]?number|serialnumber|device[_-]?token|devicetoken|setup[_-]?code|setupcode|qr[_-]?data[_-]?url|qrdataurl)$/i;

type JsonObject = Record<string, unknown>;

export interface NodeInvokeRequest {
  readonly nodeId: string;
  readonly command: string;
  readonly params: JsonObject;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
}

export interface PluginRuntime {
  readonly nodes?: {
    readonly invoke?: (request: NodeInvokeRequest) => Promise<unknown>;
    readonly list?: (...args: unknown[]) => Promise<unknown>;
  };
}

export interface GatewayResponder {
  (ok: boolean, payload?: unknown, error?: { code: string; message: string }): void;
}

export interface GatewayHandlerArgs {
  readonly params?: unknown;
  readonly respond: GatewayResponder;
  readonly assertHandlerCurrent?: () => void;
}

export interface OpenClawApi {
  readonly pluginConfig?: JsonObject;
  readonly runtime?: PluginRuntime;
  readonly registerTool?: (tool: ToolDefinition, options?: unknown) => void;
  readonly registerGatewayMethod?: (
    name: string,
    handler: (args: GatewayHandlerArgs) => Promise<void> | void,
    options?: Record<string, unknown>,
  ) => void;
  readonly registerService?: (service: { id: string; start(): void; stop(): void }) => void;
  readonly session?: {
    readonly controls?: {
      readonly registerControlUiDescriptor?: (descriptor: unknown) => void;
    };
  };
  readonly registerControlUiDescriptor?: (descriptor: unknown) => void;
}

export interface ToolDefinition {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly execute: (
    toolCallId: string,
    params: unknown,
    signal?: AbortSignal,
  ) => Promise<{ isError: boolean; details: CommandResult; content: Array<{ type: string; text: string }> }>;
}

export interface AdapterFailure {
  readonly ok: false;
  readonly error: { readonly code: string; readonly message: string };
}

export interface AdapterSuccess {
  readonly ok: true;
  readonly command: string;
  readonly deviceId: string;
  readonly receivedAt: string;
  readonly data: JsonObject;
}

export type CommandResult = AdapterSuccess | AdapterFailure;

export interface AdapterRegisterOptions {
  readonly deviceId?: string;
  readonly timeoutMs?: number;
  readonly workerPath?: string;
  readonly workerTimeoutMs?: number;
  readonly now?: () => number;
}

interface FreshnessValue extends JsonObject {
  readonly state?: unknown;
  readonly ageMs?: unknown;
}

function failure(code: string, message: string): AdapterFailure {
  return { ok: false, error: { code, message } };
}

function isPlainObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (isPlainObject(error) && typeof error.message === 'string') return error.message;
  return String(error);
}

function asErrorCode(error: unknown, fallback: string): string {
  if (error instanceof AdapterError) return error.code;
  if (isPlainObject(error) && typeof error.code === 'string') return error.code;
  return fallback;
}

function firmwareErrorCode(error: unknown): string {
  if (isPlainObject(error) && typeof error.code === 'string') {
    if (['INVALID_PARAMS', 'UNSUPPORTED_COMMAND', 'INTERNAL', 'INVALID_REQUEST'].includes(error.code)) {
      return error.code;
    }
  }
  return 'NODE_ERROR';
}

function isOfflineError(error: unknown): boolean {
  if (!isPlainObject(error)) return false;
  const code = typeof error.code === 'string' ? error.code : '';
  if (['UNAVAILABLE', 'OFFLINE', 'NOT_CONNECTED', 'DISCONNECTED'].includes(code)) return true;
  const message = typeof error.message === 'string' ? error.message : '';
  return /offline|not connected|unavailable|disconnected/i.test(message);
}

function decodeInvokeResult(result: unknown, expectedCommand: string, nodeId: string): JsonObject {
  if (!isPlainObject(result)) {
    throw new AdapterError('INVALID_RESPONSE', `${expectedCommand} returned no response envelope`);
  }
  if (result.ok === false) {
    const detail =
      isPlainObject(result.error) && typeof result.error.message === 'string'
        ? result.error.message
        : 'node command failed';
    const code = firmwareErrorCode(result.error);
    throw new AdapterError(code, `${expectedCommand} failed: ${detail}`);
  }
  if (result.nodeId !== nodeId) {
    throw new AdapterError(
      'INVALID_RESPONSE',
      `${expectedCommand} response was not from configured node ${nodeId}`,
    );
  }
  if (result.command !== expectedCommand) {
    throw new AdapterError(
      'INVALID_RESPONSE',
      `${expectedCommand} response was for unexpected command ${String(result.command)}`,
    );
  }

  if (typeof result.payloadJSON === 'string') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(result.payloadJSON);
    } catch {
      throw new AdapterError('MALFORMED_PAYLOAD', `${expectedCommand} returned malformed payloadJSON`);
    }
    if (!isPlainObject(parsed)) {
      throw new AdapterError('MALFORMED_PAYLOAD', `${expectedCommand} returned a non-object payload`);
    }
    return parsed;
  }
  if (result.payloadJSON !== undefined && result.payloadJSON !== null) {
    throw new AdapterError('MALFORMED_PAYLOAD', `${expectedCommand} returned a non-string payloadJSON`);
  }
  if (result.payload === undefined || result.payload === null) {
    throw new AdapterError('INVALID_RESPONSE', `${expectedCommand} returned no payload`);
  }
  if (!isPlainObject(result.payload)) {
    throw new AdapterError('MALFORMED_PAYLOAD', `${expectedCommand} returned a non-object payload`);
  }
  return result.payload;
}

async function invokeNodeOnce(
  runtime: PluginRuntime | undefined,
  request: {
    readonly nodeId: string;
    readonly command: string;
    readonly timeoutMs: number;
    readonly callSignal?: AbortSignal;
  },
): Promise<unknown> {
  if (!runtime || !runtime.nodes || typeof runtime.nodes.invoke !== 'function') {
    throw new AdapterError(
      'OFFLINE',
      'OpenClaw plugin runtime nodes.invoke is unavailable; command was not queued',
    );
  }
  const controller = new AbortController();
  const callSignal = request.callSignal;
  if (callSignal) {
    if (callSignal.aborted) {
      controller.abort(callSignal.reason);
    } else {
      callSignal.addEventListener('abort', () => controller.abort(callSignal.reason), { once: true });
    }
  }

  let timer: TimerHandle | null = null;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new AdapterError('REQUEST_TIMEOUT', `node command timed out after ${request.timeoutMs}ms`);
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
  } catch (error) {
    if (error instanceof AdapterError) throw error;
    if (isPlainObject(error) && typeof error.bridgeCode === 'string') {
      throw new AdapterError(error.bridgeCode, errorMessage(error));
    }
    if (controller.signal.aborted && controller.signal.reason instanceof AdapterError) {
      throw controller.signal.reason;
    }
    const message = errorMessage(error);
    if (isOfflineError(error)) {
      throw new AdapterError('OFFLINE', `${request.command} failed: ${message}`);
    }
    throw new AdapterError('NODE_ERROR', `${request.command} failed: ${message}`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function redactSensitive(value: unknown, seen: Set<object> = new Set()): unknown {
  if (Array.isArray(value)) {
    if (seen.has(value)) return null;
    seen.add(value);
    return value.map((item) => redactSensitive(item, seen));
  }
  if (isPlainObject(value)) {
    if (seen.has(value)) return null;
    seen.add(value);
    const output: JsonObject = {};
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
  private readonly client: TelemetryWorkerClient;
  private linkReady = false;

  constructor(client: TelemetryWorkerClient) {
    this.client = client;
  }

  isLinkReady(): boolean {
    return this.linkReady;
  }

  async setLinkReady(ready: boolean): Promise<boolean> {
    const value = ready === true;
    const result = await this.client.request('setLinkReady', { ready: value }, { nowMs: this.client.currentTimeMs() });
    if (!isPlainObject(result) || typeof result.linkReady !== 'boolean') {
      throw new AdapterError('WORKER_PROTOCOL_ERROR', 'setLinkReady returned an invalid result');
    }
    this.linkReady = result.linkReady;
    return result.linkReady;
  }

  async record(command: string, payload: JsonObject): Promise<boolean> {
    const result = await this.client.request(
      'record',
      { command, payload },
      { nowMs: this.client.currentTimeMs() },
    );
    if (!isPlainObject(result) || typeof result.accepted !== 'boolean') {
      throw new AdapterError('WORKER_PROTOCOL_ERROR', 'record returned an invalid result');
    }
    return result.accepted;
  }

  async recordError(command: string, code: string | undefined): Promise<string | null> {
    const params: JsonObject = { command };
    if (typeof code === 'string' && code.length > 0) params.code = code;
    const result = await this.client.request('recordError', params, { nowMs: this.client.currentTimeMs() });
    return isPlainObject(result) && typeof result.lastError === 'string' ? result.lastError : null;
  }

  async lastError(command: string): Promise<string | null> {
    const result = await this.client.request('lastError', { command }, { nowMs: this.client.currentTimeMs() });
    return isPlainObject(result) && typeof result.lastError === 'string' ? result.lastError : null;
  }

  async getPayload(command: string): Promise<unknown | null> {
    const result = await this.client.request('getPayload', { command }, { nowMs: this.client.currentTimeMs() });
    if (!isPlainObject(result) || !('payload' in result)) {
      throw new AdapterError('WORKER_PROTOCOL_ERROR', 'getPayload returned an invalid result');
    }
    return result.payload === undefined ? null : result.payload;
  }

  async freshness(
    command: string,
    options: { linkIsReady?: boolean; nowMonotonicMs?: number } = {},
  ): Promise<FreshnessValue> {
    const params: JsonObject = { command };
    if (typeof options.linkIsReady === 'boolean') params.linkIsReady = options.linkIsReady;
    const result = await this.client.request('freshness', params, {
      nowMs: options.nowMonotonicMs ?? this.client.currentTimeMs(),
    });
    if (!isPlainObject(result)) {
      throw new AdapterError('WORKER_PROTOCOL_ERROR', 'freshness returned an invalid result');
    }
    return result;
  }

  async simulationFreshness(
    command: string,
    options: { linkIsReady?: boolean; nowMonotonicMs?: number } = {},
  ): Promise<FreshnessValue> {
    const params: JsonObject = { command };
    if (typeof options.linkIsReady === 'boolean') params.linkIsReady = options.linkIsReady;
    const result = await this.client.request('simulationFreshness', params, {
      nowMs: options.nowMonotonicMs ?? this.client.currentTimeMs(),
    });
    if (!isPlainObject(result)) {
      throw new AdapterError('WORKER_PROTOCOL_ERROR', 'simulationFreshness returned an invalid result');
    }
    return result;
  }
}

interface PollCycleResult {
  readonly online: boolean;
  readonly results: readonly CommandResult[];
}

class TypeScriptPoller {
  private readonly execute: (
    command: string,
    params: JsonObject,
    options?: { signal?: AbortSignal; timeoutMs?: number; record?: boolean },
  ) => Promise<CommandResult>;
  private readonly store: WorkerTelemetryStore;
  private readonly commands: readonly string[];
  private readonly intervalMs: number;
  private readonly requestTimeoutMs: number;
  private readonly now: () => number;
  private running = false;
  private timer: TimerHandle | null = null;
  private inFlight: Promise<PollCycleResult> | null = null;

  constructor(options: {
    readonly execute: (
      command: string,
      params: JsonObject,
      options?: { signal?: AbortSignal; timeoutMs?: number; record?: boolean },
    ) => Promise<CommandResult>;
    readonly store: WorkerTelemetryStore;
    readonly commands: readonly string[];
    readonly intervalMs: number;
    readonly requestTimeoutMs: number;
    readonly now: () => number;
  }) {
    this.execute = options.execute;
    this.store = options.store;
    this.commands = options.commands;
    this.intervalMs = options.intervalMs;
    this.requestTimeoutMs = options.requestTimeoutMs;
    this.now = options.now;
  }

  private async runCycle(): Promise<PollCycleResult> {
    const results: CommandResult[] = [];
    for (const command of this.commands) {
      const result = await this.execute(command, {}, { timeoutMs: this.requestTimeoutMs, record: true });
      results.push(result);
      if (!result.ok) {
        try {
          await this.store.recordError(command, result.error.code);
        } catch {
          // Worker failure is already carried in result.error; the cycle and
          // gateway handler surface it visibly without retrying the node call.
        }
      }
    }
    const online = results.some((result) => result.ok);
    try {
      await this.store.setLinkReady(online);
    } catch {
      // The next gateway read surfaces an unavailable worker as a failure.
    }
    return { online, results };
  }

  pollOnce(): Promise<PollCycleResult> {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.runCycle().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) return;
    this.timer = setTimeout(() => {
      void this.tick();
    }, Math.max(0, delayMs));
    if (this.timer && typeof this.timer.unref === 'function') this.timer.unref();
  }

  private async tick(): Promise<void> {
    if (!this.running) return;
    const startedAt = this.now();
    try {
      await this.pollOnce();
    } catch {
      // Unexpected failures are isolated in per-command results; keep the
      // non-overlapping scheduler alive.
    }
    if (!this.running) return;
    const elapsed = Math.max(0, this.now() - startedAt);
    this.scheduleNext(this.intervalMs - elapsed);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.tick();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  isPolling(): boolean {
    return this.inFlight !== null;
  }
}

export interface TypeScriptAdapterRuntime {
  readonly client: TelemetryWorkerClient;
  readonly store: WorkerTelemetryStore;
  readonly poller: TypeScriptPoller;
  readonly executeCommand: (
    command: string,
    params?: JsonObject,
    options?: { signal?: AbortSignal; timeoutMs?: number; record?: boolean; requestId?: string | null },
  ) => Promise<CommandResult>;
  close(): void;
}

function boundedPositive(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function createTypeScriptAdapter(
  api: OpenClawApi,
  options: AdapterRegisterOptions = {},
): TypeScriptAdapterRuntime {
  const config: JsonObject = isPlainObject(api.pluginConfig) ? api.pluginConfig : {};
  const configuredDeviceId = typeof config.deviceId === 'string' ? config.deviceId : options.deviceId;
  const nodeId = typeof configuredDeviceId === 'string' ? configuredDeviceId.trim() : '';
  const configuredWorkerPath = typeof config.workerPath === 'string' ? config.workerPath : options.workerPath;
  const workerPath = typeof configuredWorkerPath === 'string' ? configuredWorkerPath.trim() : '';
  const workerTimeoutMs = boundedPositive(
    config.workerTimeoutMs ?? options.workerTimeoutMs,
    DEFAULT_WORKER_TIMEOUT_MS,
  );
  const nodeTimeoutMs = boundedPositive(options.timeoutMs, DEFAULT_NODE_TIMEOUT_MS);
  const clock = typeof options.now === 'function' ? options.now : (): number => Date.now();
  const client = new TelemetryWorkerClient({ workerPath, timeoutMs: workerTimeoutMs, now: clock });
  const store = new WorkerTelemetryStore(client);
  const seenRequestIds = new Set<string>();
  const runtime = api.runtime;

  const executeCommand = async (
    command: string,
    params: JsonObject = {},
    commandOptions: { signal?: AbortSignal; timeoutMs?: number; record?: boolean; requestId?: string | null } = {},
  ): Promise<CommandResult> => {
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
    } catch (error) {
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
        const result = await client.request(
          'record',
          { command, payload },
          { nowMs: client.currentTimeMs() },
        );
        if (!isPlainObject(result) || result.accepted !== true) {
          const code =
            isPlainObject(result) && typeof result.lastError === 'string' && result.lastError.length > 0
              ? result.lastError
              : 'MALFORMED_PAYLOAD';
          return failure(code, `${command} rejected by telemetry worker: ${code}`);
        }
      } else {
        const result = await client.request(
          'validatePayload',
          { command, payload },
          { nowMs: client.currentTimeMs() },
        );
        if (!isPlainObject(result) || typeof result.valid !== 'boolean') {
          throw new AdapterError('WORKER_PROTOCOL_ERROR', 'validatePayload returned an invalid result');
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
    } catch (error) {
      return failure(asErrorCode(error, 'TRANSPORT_ERROR'), `${command} failed: ${errorMessage(error)}`);
    }
  };

  const poller = new TypeScriptPoller({
    execute: executeCommand,
    store,
    commands: LIVE_COMMANDS,
    intervalMs: POLL_INTERVAL_MS,
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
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

function textResult(value: CommandResult): {
  isError: boolean;
  details: CommandResult;
  content: Array<{ type: string; text: string }>;
} {
  return {
    isError: Boolean(value && value.ok === false),
    details: value,
    content: [{ type: 'text', text: JSON.stringify(value) }],
  };
}

export function registerTypeScriptAdapter(api: OpenClawApi, options: AdapterRegisterOptions = {}): TypeScriptAdapterRuntime {
  const adapter = createTypeScriptAdapter(api, options);
  const config: JsonObject = isPlainObject(api.pluginConfig) ? api.pluginConfig : {};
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
  } else if (typeof api.registerControlUiDescriptor === 'function') {
    api.registerControlUiDescriptor(widgetDescriptor);
  }

  if (typeof api.registerGatewayMethod === 'function') {
    api.registerGatewayMethod(
      'clawcopter.telemetry',
      async ({ params, respond, assertHandlerCurrent }: GatewayHandlerArgs) => {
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
          const workerFailure = cycle.results.find(
            (result) => !result.ok && result.error.code.startsWith('WORKER_'),
          );
          if (workerFailure && !workerFailure.ok) {
            respond(false, undefined, {
              code: workerFailure.error.code,
              message: workerFailure.error.message,
            });
            return;
          }
          const linkReady = adapter.store.isLinkReady();
          const payload: JsonObject = { online: linkReady };
          const freshness: JsonObject = {};
          const simulationFreshness: JsonObject = {};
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
        } catch (error) {
          respond(false, undefined, {
            code: asErrorCode(error, 'ERROR'),
            message: errorMessage(error),
          });
        }
      },
      { scope: 'operator.read', profileAccess: 'required' },
    );
    const deliveryClock = typeof options.now === 'function' ? options.now : (): number => Date.now();
    api.registerGatewayMethod(
      'clawcopter.inspection',
      inspectionDelivery.createInspectionDeliveryHandler({
        getDeliveryDir: () => config.inspectionDeliveryDir,
        now: deliveryClock,
      }),
      { scope: 'operator.read', profileAccess: 'required' },
    );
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
    const tool: ToolDefinition = {
      name: 'clawcopter',
      label: 'ClawCopter Bridge',
      description:
        'Read-only telemetry from the explicitly configured ClawCopter node. Actions map to allowlisted firmware ' +
        'read commands: info=device.info, status=device.status, wifi=wifi.status, ' +
        'diagnostics=clawcopter.diagnostics, estimator=clawcopter.estimator. Motion, arming, and motor ' +
        'controls are not available. Commands are attempted once with a bounded timeout and are never queued.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: {
            type: 'string',
            enum: Object.keys(ACTION_TO_COMMAND),
            description: 'Read-only firmware command to request.',
          },
        },
        required: ['action'],
      },
      execute: async (_toolCallId: string, params: unknown, signal?: AbortSignal) => {
        const action = isPlainObject(params) && typeof params.action === 'string' ? params.action : '';
        const command = Object.prototype.hasOwnProperty.call(ACTION_TO_COMMAND, action)
          ? ACTION_TO_COMMAND[action]
          : undefined;
        if (!command) {
          return textResult(
            failure('UNSUPPORTED_ACTION', `action is not exposed by the read-only bridge: ${String(action)}`),
          );
        }
        return textResult(await adapter.executeCommand(command, {}, { signal }));
      },
    };
    api.registerTool(tool, { name: 'clawcopter' });
  }

  return adapter;
}
