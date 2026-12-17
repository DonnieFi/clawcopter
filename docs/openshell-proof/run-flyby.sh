#!/usr/bin/env bash
# One explicit entrypoint for the non-photographic Santa's Flyby inspection.
# Photographic mode fails closed. OpenShell mode does not fall back to offline.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
exec python3 "$ROOT/docs/openshell-proof/flyby_inspection.py" "$@"
