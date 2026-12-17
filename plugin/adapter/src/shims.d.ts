// Minimal ambient declarations for the Node.js surface used by the adapter.
// Keeping them local lets the adapter build with `types: []` and no committed
// node_modules, matching the rest of the offline plugin package.

declare const process: {
  readonly pid: number;
  readonly execPath: string;
  cwd(): string;
};

declare const performance: { now(): number } | undefined;

declare function setTimeout(handler: () => void, timeoutMs?: number): TimerHandle;
declare function clearTimeout(handle: TimerHandle): void;

interface TimerHandle {
  unref?(): void;
}

interface AbortSignal {
  readonly aborted: boolean;
  readonly reason: unknown;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
}

declare class AbortController {
  readonly signal: AbortSignal;
  abort(reason?: unknown): void;
}

interface Buffer {
  toString(encoding?: string): string;
}

declare const Buffer: {
  byteLength(input: string, encoding?: string): number;
  from(input: string, encoding?: string): Buffer;
};

declare function require(id: string): unknown;

declare module 'node:child_process' {
  interface ChildWritable {
    write(chunk: string): boolean;
    end(): void;
    destroy(): void;
    on(event: 'error', listener: (error: Error) => void): void;
    unref?(): void;
  }

  interface ChildReadable {
    on(event: 'data', listener: (chunk: string | Buffer) => void): void;
    destroy(): void;
    unref?(): void;
  }

  interface ChildProcessHandle {
    readonly pid?: number;
    readonly stdin: ChildWritable | null;
    readonly stdout: ChildReadable | null;
    readonly stderr: ChildReadable | null;
    on(event: 'spawn', listener: () => void): void;
    on(event: 'error', listener: (error: Error) => void): void;
    on(event: 'exit' | 'close', listener: (code: number | null, signal: string | null) => void): void;
    unref(): void;
    kill(signal?: string): boolean;
  }

  interface SpawnOptions {
    readonly stdio: ['pipe' | 'ignore', 'pipe' | 'ignore', 'pipe' | 'ignore'];
    readonly env: Record<string, string>;
    readonly shell: false;
  }

  export function spawn(command: string, args: readonly string[], options: SpawnOptions): ChildProcessHandle;
}
