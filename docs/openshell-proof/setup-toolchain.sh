#!/usr/bin/env bash
# Download and verify the pinned OpenShell v0.1.12 CLI, gateway and VM compute
# driver into the worktree-local .openshell/ directory. No system package
# installation and no modification of the host user's OpenShell state.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PROOF_DIR="$ROOT/docs/openshell-proof"
TOOLCHAIN_DIR="$ROOT/.openshell/v0.1.12"
BIN_DIR="$TOOLCHAIN_DIR/bin"
DOWNLOAD_DIR="$TOOLCHAIN_DIR/downloads"
RELEASE_TAG="v0.1.12"
RELEASE_URL="https://github.com/ai-openshell/openshell/releases/download/${RELEASE_TAG}"

mkdir -p "$BIN_DIR" "$DOWNLOAD_DIR"

artifacts=(
  "c7a405a031cd2900d04a6489980a01653b6adac003b821dba0d5cc0e46240b5d openshell-x86_64-unknown-linux-musl.tar.gz"
  "7bc66d05fce1f374f5d1b3a03b85ffb3feeb89a90c3caec60fed597b7577b6b5 openshell-gateway-x86_64-unknown-linux-gnu.tar.gz"
  "df6795e74153642dfcb41b4ea385029c9eff74f82f0acfc24cdd0f340a72fa46 openshell-driver-vm-x86_64-unknown-linux-gnu.tar.gz"
)

for entry in "${artifacts[@]}"; do
  expected="${entry%% *}"
  name="${entry#* }"
  archive="$DOWNLOAD_DIR/$name"
  if [[ ! -f "$archive" ]]; then
    echo "downloading $name"
    curl -fLsS --retry 3 --max-time 180 -o "$archive" "$RELEASE_URL/$name"
  fi
  actual="$(sha256sum "$archive" | awk '{print $1}')"
  if [[ "$actual" != "$expected" ]]; then
    echo "checksum mismatch for $name: expected $expected got $actual" >&2
    exit 1
  fi
  tar -xzf "$archive" -C "$BIN_DIR"
done

chmod +x \
  "$BIN_DIR/openshell" \
  "$BIN_DIR/openshell-gateway" \
  "$BIN_DIR/openshell-driver-vm"

printf 'OpenShell toolchain verified in %s\n' "$BIN_DIR"
"$BIN_DIR/openshell" --version
"$BIN_DIR/openshell-gateway" --version
"$BIN_DIR/openshell-driver-vm" --version
