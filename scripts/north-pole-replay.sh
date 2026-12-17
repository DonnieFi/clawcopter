#!/usr/bin/env bash
# Offline, local-only North Pole synthetic prototype replay.
# No hardware, Gateway, OpenShell, account or paid service is used.
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
exec python3 -B "$ROOT/scripts/north-pole-replay.py" "$@"
