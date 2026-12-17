#!/usr/bin/env node
'use strict';

/*
 * Synthetic latency comparison for the v1 telemetry core:
 *   - JavaScript baseline store (plugin/src/live-telemetry.cjs)
 *   - Rust pure core (cargo --bin telemetry-bench)
 *   - Rust worker over local NDJSON stdio (one request/response at a time)
 *
 * These measurements are single-host synthetic test timings, not hardware,
 * flight, deployment, or real-time guarantees. No network is used.
 */

const { spawn, execFileSync } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');

const { createTelemetryStore } = require('../../plugin/src/live-telemetry.cjs');

const WORKSPACE = path.resolve(__dirname, '..', 'Cargo.toml');
const ITERATIONS = Number(process.argv[2] || 200_000);
const IPC_ITERATIONS = Number(process.argv[3] || 2_000);

function estimator(samples) {
  return {
    schema: 'clawcopter.estimator.v1',
    simulated: true,
    motorOutputs: false,
    estimator: 'esp-drone-sensfusion6',
    estimatorReady: true,
    commanderReady: true,
    yawDeg: 12.5,
    rollDeg: 0.1,
    pitchDeg: -0.1,
    altitudeM: 0.6,
    phase: 'hover',
    samples,
    missedDeadlines: 0,
  };
}

function benchmarkJs(iterations) {
  let now = 1000;
  const store = createTelemetryStore({ now: () => now });
  store.setLinkReady(true);
  let checksum = 0;
  const payload = estimator(0);
  const start = process.hrtime.bigint();
  for (let index = 0; index < iterations; index += 1) {
    now = 1000 + index;
    payload.samples = index;
    if (store.record('clawcopter.estimator', payload)) checksum += 1;
    const freshness = store.freshness('clawcopter.estimator');
    checksum += freshness.state === 'fresh' ? 1 : freshness.state === 'stale' ? 2 : 3;
  }
  const elapsedNs = Number(process.hrtime.bigint() - start);
  return {
    ops: iterations * 2,
    elapsedMs: elapsedNs / 1e6,
    nsPerOp: Math.round(elapsedNs / (iterations * 2)),
    checksum,
  };
}

function cargoTargetDirectory() {
  const metadata = execFileSync(
    'cargo',
    ['metadata', '--format-version', '1', '--no-deps', '--manifest-path', WORKSPACE],
    { encoding: 'utf8' },
  );
  return JSON.parse(metadata).target_directory;
}

function benchmarkRustCore(iterations) {
  const stdout = execFileSync(
    'cargo',
    [
      'run',
      '--release',
      '--quiet',
      '--locked',
      '--manifest-path',
      WORKSPACE,
      '--bin',
      'telemetry-bench',
      '--',
      String(iterations),
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const line = stdout
    .trim()
    .split('\n')
    .filter((item) => item.trim().startsWith('{'))
    .pop();
  if (!line) throw new Error(`unexpected telemetry-bench output: ${stdout}`);
  return JSON.parse(line);
}

async function benchmarkWorker(iterations) {
  const target = cargoTargetDirectory();
  const workerPath = path.join(target, 'release', 'telemetry-worker');
  execFileSync(
    'cargo',
    [
      'build',
      '--release',
      '--quiet',
      '--locked',
      '--manifest-path',
      WORKSPACE,
      '--bin',
      'telemetry-worker',
    ],
    { stdio: ['ignore', 'inherit', 'inherit'] },
  );

  const child = spawn(workerPath, [], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  const responses = lines[Symbol.asyncIterator]();
  let nextId = 1;

  async function request(op, nowMs, params) {
    const id = `bench-${nextId}`;
    nextId += 1;
    child.stdin.write(
      `${JSON.stringify({ v: 1, id, op, nowMs, params })}\n`,
    );
    const next = await responses.next();
    if (next.done) throw new Error('worker exited before responding');
    const response = JSON.parse(next.value);
    if (response.id !== id || response.ok !== true) {
      throw new Error(`unexpected worker response: ${next.value}`);
    }
    return response;
  }

  await request('setLinkReady', 1000, { ready: true });
  for (let index = 0; index < 10; index += 1) {
    await request('record', 1000 + index, {
      command: 'clawcopter.estimator',
      payload: estimator(index),
    });
  }

  let checksum = 0;
  const start = process.hrtime.bigint();
  for (let index = 0; index < iterations; index += 1) {
    const nowMs = 2000 + index;
    const record = await request('record', nowMs, {
      command: 'clawcopter.estimator',
      payload: estimator(index),
    });
    if (record.result.accepted) checksum += 1;
    const freshness = await request('freshness', nowMs, {
      command: 'clawcopter.estimator',
    });
    checksum += freshness.result.state === 'fresh' ? 1 : freshness.result.state === 'stale' ? 2 : 3;
  }
  const elapsedNs = Number(process.hrtime.bigint() - start);

  await request('shutdown', 0, {});
  child.stdin.end();
  const exitCode = await new Promise((resolve) => child.once('close', resolve));
  if (exitCode !== 0) throw new Error(`worker exited with ${exitCode}`);

  return {
    ops: iterations * 2,
    elapsedMs: elapsedNs / 1e6,
    nsPerOp: Math.round(elapsedNs / (iterations * 2)),
    nsPerRoundTrip: Math.round(elapsedNs / iterations),
    checksum,
  };
}

async function main() {
  const js = benchmarkJs(ITERATIONS);
  const rustCore = benchmarkRustCore(ITERATIONS);
  const ipc = await benchmarkWorker(IPC_ITERATIONS);
  const report = {
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      note: 'single-host synthetic benchmark; not hardware or real-time evidence',
    },
    js,
    rustCore,
    workerIpc: ipc,
    speedupCore: Number((js.nsPerOp / rustCore.nsPerOp).toFixed(2)),
  };
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(error.stack || String(error));
  process.exit(1);
});
