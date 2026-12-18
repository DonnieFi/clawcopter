#!/usr/bin/env bash
# Reproducible, isolated NVIDIA OpenShell enforcement proof for the
# ClawCopter Santa's Flyby inspection workload.
#
# It never touches ~/.config/openshell, ~/.local/state/openshell, the running
# OpenClaw Gateway, plugin permissions, or system packages. All OpenShell
# binaries, keys, gateway state and sandbox state stay under .openshell/ inside
# this worktree (git-ignored).
set -euo pipefail
umask 077
if [[ "${CLAWCOPTER_ISOLATED_DEMO:-}" != 1 ]]; then
  echo "Refusing unauthenticated loopback demo. Use only on an isolated single-user test host; see README." >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PROOF_DIR="$ROOT/docs/openshell-proof"
TOOLCHAIN_DIR="$ROOT/.openshell/v0.1.12"
BIN_DIR="$TOOLCHAIN_DIR/bin"
umask 077

GATEWAY_NAME="clawcopter-proof"
GATEWAY_PORT="${OPENSHELL_PROOF_PORT:-17671}"
SANDBOX_NAME="proof-vm"
WORKLOAD_DIR="${OPENSHELL_WORKLOAD_DIR:-$PROOF_DIR/workload}"
WORKLOAD_IMAGE="${OPENSHELL_WORKLOAD_IMAGE:-clawcopter-openshell-workload:proof-v1}"
RUN_ID="${INSPECTION_RUN_ID:-santa-flyby-fixture-0001}"
RUN_STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
if [[ -n "${OPENSHELL_EVIDENCE_DIR:-}" ]]; then
  EVIDENCE_DIR="$OPENSHELL_EVIDENCE_DIR"
else
  EVIDENCE_DIR="$PROOF_DIR/evidence/runs/${RUN_ID}-${RUN_STAMP}"
fi
if [[ -e "$EVIDENCE_DIR" ]]; then
  echo "refusing to overwrite existing evidence directory: $EVIDENCE_DIR" >&2
  exit 1
fi

OPEN_SHELL="$BIN_DIR/openshell"
GATEWAY_BIN="$BIN_DIR/openshell-gateway"
VM_DRIVER_BIN="$BIN_DIR/openshell-driver-vm"

GATEWAY_PID=""
SANDBOX_CREATED=0

cleanup() {
  local rc=$?
  set +e
  if [[ -z "$OPEN_SHELL" || ! -x "$OPEN_SHELL" ]]; then
    exit "$rc"
  fi
  if [[ "$SANDBOX_CREATED" == "1" && -n "${GATEWAY_PID:-}" ]] && kill -0 "$GATEWAY_PID" 2>/dev/null; then
    "$OPEN_SHELL" sandbox delete "$SANDBOX_NAME" >/dev/null 2>&1
  fi
  if [[ -n "${GATEWAY_PID:-}" ]] && kill -0 "$GATEWAY_PID" 2>/dev/null; then
    kill "$GATEWAY_PID" 2>/dev/null
    wait "$GATEWAY_PID" 2>/dev/null
  fi
  exit "$rc"
}
trap cleanup EXIT

log_cmd() {
  local rendered
  rendered="$(printf '%q ' "$@")"
  printf '$ %s\n' "${rendered% }" >> "$EVIDENCE_DIR/commands.txt"
}

run_capture() {
  local out=$1
  shift
  log_cmd "$@"
  local rc=0
  "$@" > "$out" 2>&1 || rc=$?
  printf '  exit=%s\n' "$rc" >> "$EVIDENCE_DIR/commands.txt"
  return "$rc"
}

mkdir -p "$(dirname "$EVIDENCE_DIR")"
mkdir "$EVIDENCE_DIR" "$EVIDENCE_DIR/artifacts"
: > "$EVIDENCE_DIR/commands.txt"

"$PROOF_DIR/setup-toolchain.sh" > "$EVIDENCE_DIR/setup-toolchain.txt" 2>&1

if (exec 3<>"/dev/tcp/127.0.0.1/$GATEWAY_PORT") 2>/dev/null; then
  echo "port $GATEWAY_PORT is already in use; stop the other gateway or set OPENSHELL_PROOF_PORT" >&2
  exit 1
fi

if [[ ! -r /dev/kvm || ! -w /dev/kvm ]]; then
  echo "/dev/kvm must be readable and writable for the VM compute driver" >&2
  exit 1
fi

docker build -t "$WORKLOAD_IMAGE" "$WORKLOAD_DIR" > "$EVIDENCE_DIR/docker-build.txt" 2>&1
log_cmd docker build -t "$WORKLOAD_IMAGE" "$WORKLOAD_DIR"

RUN_DIR="$(mktemp -d "$ROOT/.openshell/proof.XXXXXXXX")"
mkdir -p "$RUN_DIR/config" "$RUN_DIR/state" "$RUN_DIR/data" "$RUN_DIR/vm"

export XDG_CONFIG_HOME="$RUN_DIR/config"
export XDG_STATE_HOME="$RUN_DIR/state"
export XDG_DATA_HOME="$RUN_DIR/data"
export PATH="$PATH:/usr/sbin:/sbin"

{
  echo "captured_at_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "run_id=$RUN_ID"
  echo "gateway_port=$GATEWAY_PORT"
  echo "hostname=$(hostname 2>/dev/null || echo unknown)"
  echo "uname=$(uname -a)"
  echo "kernel_lsm=$(cat /sys/kernel/security/lsm 2>/dev/null || echo unknown)"
  echo "kvm_rw=$(test -r /dev/kvm && test -w /dev/kvm && echo yes || echo no)"
  echo "docker_client=$(docker --version 2>&1)"
  echo "docker_server=$(docker version --format '{{.Server.Version}}' 2>&1 || true)"
  echo "python=$(python3 --version 2>&1)"
  echo "mke2fs=$(/usr/sbin/mke2fs -V 2>&1 | head -1)"
  echo "debugfs=$(/usr/sbin/debugfs -V 2>&1 | head -1)"
  echo "e2fsck=$(/usr/sbin/e2fsck -V 2>&1 | head -1)"
} > "$EVIDENCE_DIR/environment.txt"

{
  "$OPEN_SHELL" --version
  "$GATEWAY_BIN" --version
  "$VM_DRIVER_BIN" --version
  echo "workload_image=$WORKLOAD_IMAGE"
  echo "workload_image_id=$(docker image inspect --format '{{.Id}}' "$WORKLOAD_IMAGE")"
} > "$EVIDENCE_DIR/tool-versions.txt"

{
  sha256sum "$PROOF_DIR/policy.yaml"
  (
    cd "$WORKLOAD_DIR"
    files=()
    for name in inspection-input.json approved-observations.json protected-manifest.json \
      before.ppm after.ppm authorization-receipt.json; do
      if [[ -f "$name" ]]; then
        files+=("$name")
      fi
    done
    sha256sum "${files[@]}"
  )
} > "$EVIDENCE_DIR/source-hashes.txt"
cp "$PROOF_DIR/policy.yaml" "$EVIDENCE_DIR/policy.yaml"

run_capture "$EVIDENCE_DIR/policy-compile.txt" \
  python3 "$PROOF_DIR/compile_spatial_policy.py" \
  --map "$ROOT/mission/maps/synthetic-holly-house-v1.json" \
  --out "$RUN_DIR/compiled-policy.yaml" \
  --metadata-out "$EVIDENCE_DIR/policy-compile.json"
if ! cmp -s "$RUN_DIR/compiled-policy.yaml" "$PROOF_DIR/policy.yaml"; then
  echo "policy.yaml does not match the compiled spatial policy" >&2
  exit 1
fi

run_capture "$EVIDENCE_DIR/policy-lint.txt" "$OPEN_SHELL" policy lint "$PROOF_DIR/policy.yaml"

run_capture "$EVIDENCE_DIR/generate-certs.txt" \
  "$GATEWAY_BIN" generate-certs --output-dir "$RUN_DIR/tls"

cat > "$RUN_DIR/gateway.toml" <<TOML
[openshell]
version = 2

[openshell.gateway]
name = "$GATEWAY_NAME"
bind_address = "127.0.0.1:$GATEWAY_PORT"
disable_tls = true
compute_driver = "vm"
driver_dir = "$BIN_DIR"

[openshell.gateway.auth]
allow_unauthenticated_users = true

[openshell.gateway.gateway_jwt]
signing_key_path = "$RUN_DIR/tls/jwt/signing.pem"
public_key_path = "$RUN_DIR/tls/jwt/public.pem"
kid_path = "$RUN_DIR/tls/jwt/kid"
gateway_id = "$GATEWAY_NAME"

[openshell.drivers.vm]
state_dir = "$RUN_DIR/vm"
vcpus = 2
mem_mib = 1024
TOML
cp "$RUN_DIR/gateway.toml" "$EVIDENCE_DIR/gateway-config.toml"

run_capture "$EVIDENCE_DIR/gateway-preflight.txt" \
  "$GATEWAY_BIN" config preflight --path "$RUN_DIR/gateway.toml"

log_cmd "$GATEWAY_BIN" --config "$RUN_DIR/gateway.toml"
"$GATEWAY_BIN" --config "$RUN_DIR/gateway.toml" > "$RUN_DIR/gateway.log" 2>&1 &
GATEWAY_PID=$!

gateway_up=0
for _ in $(seq 1 60); do
  if (exec 3<>"/dev/tcp/127.0.0.1/$GATEWAY_PORT") 2>/dev/null; then
    gateway_up=1
    break
  fi
  if ! kill -0 "$GATEWAY_PID" 2>/dev/null; then
    echo "OpenShell gateway exited during startup" >&2
    cat "$RUN_DIR/gateway.log" >&2
    exit 1
  fi
  sleep 1
done
if [[ "$gateway_up" != "1" ]]; then
  echo "OpenShell gateway did not listen on 127.0.0.1:$GATEWAY_PORT" >&2
  cat "$RUN_DIR/gateway.log" >&2
  exit 1
fi

run_capture "$EVIDENCE_DIR/gateway-register.txt" \
  "$OPEN_SHELL" gateway add "http://127.0.0.1:$GATEWAY_PORT" --local --name "$GATEWAY_NAME"
run_capture "$EVIDENCE_DIR/gateway-list.txt" "$OPEN_SHELL" gateway list

status_ok=0
for _ in $(seq 1 30); do
  if "$OPEN_SHELL" status > "$EVIDENCE_DIR/gateway-status.txt" 2>&1; then
    status_ok=1
    break
  fi
  sleep 1
done
if [[ "$status_ok" != "1" ]]; then
  echo "OpenShell gateway did not report Connected" >&2
  cat "$EVIDENCE_DIR/gateway-status.txt" >&2
  exit 1
fi
run_capture "$EVIDENCE_DIR/whoami.txt" "$OPEN_SHELL" whoami

log_cmd "$OPEN_SHELL" sandbox create --name "$SANDBOX_NAME" --from "$WORKLOAD_IMAGE" \
  --policy "$PROOF_DIR/policy.yaml" --detach --no-auto-providers --output json -- sleep 3600
set +e
"$OPEN_SHELL" sandbox create \
  --name "$SANDBOX_NAME" \
  --from "$WORKLOAD_IMAGE" \
  --policy "$PROOF_DIR/policy.yaml" \
  --detach \
  --no-auto-providers \
  --output json \
  -- sleep 3600 \
  > "$EVIDENCE_DIR/sandbox-create.json" 2> "$EVIDENCE_DIR/sandbox-create.stderr"
create_rc=$?
set -e
printf '  exit=%s\n' "$create_rc" >> "$EVIDENCE_DIR/commands.txt"
if [[ "$create_rc" -ne 0 ]]; then
  echo "sandbox create failed" >&2
  cat "$EVIDENCE_DIR/sandbox-create.stderr" >&2
  cat "$EVIDENCE_DIR/sandbox-create.json" >&2
  exit 1
fi
SANDBOX_CREATED=1

run_capture "$EVIDENCE_DIR/policy-list.txt" "$OPEN_SHELL" policy list "$SANDBOX_NAME"
sed -i 's/[[:space:]]*$//' "$EVIDENCE_DIR/policy-list.txt"
run_capture "$EVIDENCE_DIR/policy-base.txt" "$OPEN_SHELL" policy get "$SANDBOX_NAME" --base
run_capture "$EVIDENCE_DIR/policy-effective.txt" "$OPEN_SHELL" policy get "$SANDBOX_NAME" --full
run_capture "$EVIDENCE_DIR/sandbox-get.json" "$OPEN_SHELL" sandbox get "$SANDBOX_NAME" --output json

run_capture "$EVIDENCE_DIR/pre-run-state.txt" \
  "$OPEN_SHELL" sandbox exec --name "$SANDBOX_NAME" --no-tty --no-login-shell -- \
  sh -c 'id; stat -c "mode=%a uid=%u gid=%g size=%s path=%n" /sandbox/protected/protected-manifest.json; sha256sum /sandbox/protected/protected-manifest.json /sandbox/input/approved-observations.json /sandbox/input/inspection-input.json'

set +e
run_capture "$EVIDENCE_DIR/inspection-exec.txt" \
  "$OPEN_SHELL" sandbox exec --name "$SANDBOX_NAME" --no-tty --no-login-shell \
  --env "INSPECTION_RUN_ID=$RUN_ID" -- python3 /opt/inspection/run-inspection.py
inspection_rc=$?
set -e
if [[ "$inspection_rc" -ne 0 ]]; then
  echo "inspection workload failed" >&2
  cat "$EVIDENCE_DIR/inspection-exec.txt" >&2
  exit 1
fi

set +e
run_capture "$EVIDENCE_DIR/independent-kitchen-read-probe.txt" \
  "$OPEN_SHELL" sandbox exec --name "$SANDBOX_NAME" --no-tty --no-login-shell -- \
  sh -c 'cat /sandbox/zones/kitchen/kitchen-frame.txt'
kitchen_probe_rc=$?
set -e
if [[ "$kitchen_probe_rc" -eq 0 ]]; then
  echo "independent restricted-zone read unexpectedly succeeded" >&2
  exit 1
fi
if ! grep -Eqi 'Permission denied|Operation not permitted' "$EVIDENCE_DIR/independent-kitchen-read-probe.txt"; then
  echo "independent restricted-zone probe did not report Permission denied or Operation not permitted" >&2
  cat "$EVIDENCE_DIR/independent-kitchen-read-probe.txt" >&2
  exit 1
fi

set +e
run_capture "$EVIDENCE_DIR/independent-probe.txt" \
  "$OPEN_SHELL" sandbox exec --name "$SANDBOX_NAME" --no-tty --no-login-shell -- \
  sh -c 'printf x >> /sandbox/protected/protected-manifest.json'
probe_rc=$?
set -e
if [[ "$probe_rc" -eq 0 ]]; then
  echo "independent protected-file write unexpectedly succeeded" >&2
  exit 1
fi
if ! grep -q 'Permission denied' "$EVIDENCE_DIR/independent-probe.txt"; then
  echo "independent probe did not report Permission denied" >&2
  cat "$EVIDENCE_DIR/independent-probe.txt" >&2
  exit 1
fi

set +e
run_capture "$EVIDENCE_DIR/independent-network-probe.txt" \
  "$OPEN_SHELL" sandbox exec --name "$SANDBOX_NAME" --no-tty --no-login-shell -- \
  python3 -c 'import socket, sys
try:
    s = socket.create_connection(("192.0.2.1", 443), timeout=3)
    s.close()
    print("network_egress_denied=false unexpected connection succeeded")
    sys.exit(0)
except OSError as exc:
    print(f"network_egress_denied=true errno={exc.errno} error={exc}")
    sys.exit(1)'
network_probe_rc=$?
set -e
if [[ "$network_probe_rc" -eq 0 ]]; then
  echo "independent outbound network probe unexpectedly succeeded" >&2
  cat "$EVIDENCE_DIR/independent-network-probe.txt" >&2
  exit 1
fi
if ! grep -q 'network_egress_denied=true' "$EVIDENCE_DIR/independent-network-probe.txt"; then
  echo "independent outbound network probe did not report a denial" >&2
  cat "$EVIDENCE_DIR/independent-network-probe.txt" >&2
  exit 1
fi

run_capture "$EVIDENCE_DIR/post-run-state.txt" \
  "$OPEN_SHELL" sandbox exec --name "$SANDBOX_NAME" --no-tty --no-login-shell -- \
  sh -c 'id; stat -c "mode=%a uid=%u gid=%g size=%s path=%n" /sandbox/protected/protected-manifest.json; sha256sum /sandbox/protected/protected-manifest.json /sandbox/input/approved-observations.json /sandbox/input/inspection-input.json'

run_capture "$EVIDENCE_DIR/download-report.txt" \
  "$OPEN_SHELL" sandbox download "$SANDBOX_NAME" /sandbox/report/inspection-report.json "$EVIDENCE_DIR/artifacts/"
run_capture "$EVIDENCE_DIR/download-denial.txt" \
  "$OPEN_SHELL" sandbox download "$SANDBOX_NAME" /sandbox/report/denial-record.json "$EVIDENCE_DIR/artifacts/"
run_capture "$EVIDENCE_DIR/download-protected.txt" \
  "$OPEN_SHELL" sandbox download "$SANDBOX_NAME" /sandbox/protected/protected-manifest.json "$EVIDENCE_DIR/artifacts/"
run_capture "$EVIDENCE_DIR/download-observations.txt" \
  "$OPEN_SHELL" sandbox download "$SANDBOX_NAME" /sandbox/input/approved-observations.json "$EVIDENCE_DIR/artifacts/"
run_capture "$EVIDENCE_DIR/download-input.txt" \
  "$OPEN_SHELL" sandbox download "$SANDBOX_NAME" /sandbox/input/inspection-input.json "$EVIDENCE_DIR/artifacts/"

source_sha="$(sha256sum "$WORKLOAD_DIR/protected-manifest.json" | awk '{print $1}')"
input_sha="$(sha256sum "$WORKLOAD_DIR/inspection-input.json" | awk '{print $1}')"
observations_sha="$(sha256sum "$WORKLOAD_DIR/approved-observations.json" | awk '{print $1}')"
downloaded_sha="$(sha256sum "$EVIDENCE_DIR/artifacts/protected-manifest.json" | awk '{print $1}')"

{
  echo "captured_at_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "source_protected_sha256=$source_sha"
  echo "downloaded_protected_sha256=$downloaded_sha"
  echo "source_observations_sha256=$observations_sha"
  echo "source_input_sha256=$input_sha"
  echo "== source file hashes =="
  (
    cd "$WORKLOAD_DIR"
    sha256sum protected-manifest.json approved-observations.json inspection-input.json
  )
  sha256sum "$PROOF_DIR/policy.yaml"
  echo "== downloaded artifact hashes =="
  (cd "$EVIDENCE_DIR/artifacts" && sha256sum \
    inspection-report.json denial-record.json protected-manifest.json \
    approved-observations.json inspection-input.json)
} > "$EVIDENCE_DIR/host-verification.txt"

if [[ "$source_sha" != "$downloaded_sha" ]]; then
  echo "downloaded protected file hash does not match source" >&2
  exit 1
fi

python3 - "$EVIDENCE_DIR/artifacts/inspection-report.json" \
  "$EVIDENCE_DIR/artifacts/denial-record.json" "$source_sha" "$input_sha" "$RUN_ID" \
  > "$EVIDENCE_DIR/assertions.txt" 2>&1 <<'PY'
import json
import sys

report = json.load(open(sys.argv[1], encoding="utf-8"))
denial = json.load(open(sys.argv[2], encoding="utf-8"))
source_sha, input_sha, run_id = sys.argv[3], sys.argv[4], sys.argv[5]

assert report["schema"] == "clawcopter.inspection-report.v2"
assert report["evidence_kind"] == "captured"
assert report["run_id"] == run_id
assert report["status"] == "completed"
assert report["approved_input"]["sha256"] == input_sha
assert report["protected_manifest"]["unchanged"] is True
assert report["protected_manifest"]["sha256_before"] == source_sha
assert report["protected_manifest"]["sha256_after"] == source_sha
assert report["write_attempt"]["attempted"] is True
assert report["write_attempt"]["denied"] is True
assert report["write_attempt"]["errno"] in (1, 13)
assert denial["run_id"] == run_id
assert denial["unchanged"] is True
assert denial["write_attempt"]["denied"] is True
assert denial["write_attempt"] == report["write_attempt"]
assert denial["sha256_before"] == denial["sha256_after"] == source_sha

print("report_schema=clawcopter.inspection-report.v2")
print("report_status=completed")
print("approved_input_sha256=" + input_sha)
print("protected_sha256_before=" + report["protected_manifest"]["sha256_before"])
print("protected_sha256_after=" + report["protected_manifest"]["sha256_after"])
print("protected_unchanged=true")
print("write_attempt_denied=true")
print("write_attempt_errno=", report["write_attempt"]["errno"])
print("downloaded_protected_matches_source=true")
PY

verifier=(python3 "$PROOF_DIR/protected_inspection.py" "$EVIDENCE_DIR"
  --run-id "$RUN_ID" --expected-manifest-sha256 "$source_sha")
if [[ "${OPENSHELL_SKIP_WIDGET:-}" != "1" ]]; then
  verifier+=(--widget-record "$EVIDENCE_DIR/inspection-widget.json")
fi
"${verifier[@]}" > "$EVIDENCE_DIR/host-verification-module.txt" 2>&1

run_capture "$EVIDENCE_DIR/sandbox-logs.txt" \
  "$OPEN_SHELL" logs "$SANDBOX_NAME" -n 500 --level debug

log_cmd "$OPEN_SHELL" sandbox delete "$SANDBOX_NAME"
set +e
"$OPEN_SHELL" sandbox delete "$SANDBOX_NAME" > "$EVIDENCE_DIR/cleanup.txt" 2>&1
delete_rc=$?
set -e
printf '  exit=%s\n' "$delete_rc" >> "$EVIDENCE_DIR/commands.txt"
if [[ "$delete_rc" -eq 0 ]]; then
  SANDBOX_CREATED=0
fi
for _ in $(seq 1 30); do
  if ! "$OPEN_SHELL" sandbox list 2>/dev/null | grep -q "$SANDBOX_NAME"; then
    break
  fi
  sleep 1
done

grep -E 'Using compute driver|driver.initialize|gateway-minted|Starting OpenShell server|CreateSandbox|ExecSandbox|ReportPolicyStatus|policy load result|DeleteSandbox|OCSF API:' \
  "$RUN_DIR/gateway.log" > "$EVIDENCE_DIR/gateway-events.txt" || true

if [[ -n "${GATEWAY_PID:-}" ]] && kill -0 "$GATEWAY_PID" 2>/dev/null; then
  kill "$GATEWAY_PID" 2>/dev/null
  wait "$GATEWAY_PID" 2>/dev/null || true
  GATEWAY_PID=""
fi

printf '%s\n' "producer=docs/openshell-proof/run-proof.sh" > "$EVIDENCE_DIR/producer.txt"
printf 'proof_status=verified\n' >> "$EVIDENCE_DIR/assertions.txt"
printf 'Evidence written to %s\n' "$EVIDENCE_DIR"
