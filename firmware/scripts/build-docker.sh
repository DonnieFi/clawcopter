#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
settings_dir="${1:-$here/private}"
build_dir="${2:-build}"

if [[ ! -f "$settings_dir/settings.h" ]]; then
    echo "Missing $settings_dir/settings.h; copy settings.example.h there first." >&2
    exit 1
fi
if [[ ! -d "$here/../../esp-drone" || ! -d "$here/../../clawcopter-node" ]]; then
    echo "Sibling esp-drone and clawcopter-node checkouts are required." >&2
    exit 1
fi

parent="$(cd "$here/../.." && pwd)"
settings_dir="$(cd "$settings_dir" && pwd)"
[[ "$build_dir" =~ ^build[-_a-zA-Z0-9.]*$ ]] || { echo "Expected build directory named build*" >&2; exit 1; }
mkdir -p "$here/private/cache"
docker run --rm \
    -v "$here":/work/drone/firmware \
    --tmpfs /work/drone/firmware/private:ro \
    -v "$parent/esp-drone/main":/work/esp-drone/main:ro \
    -v "$parent/esp-drone/components":/work/esp-drone/components:ro \
    -v "$parent/clawcopter-node/components":/work/clawcopter-node/components:ro \
    -v "$here/private/cache":/opt/esp/root_managed_components \
    -v "$settings_dir/settings.h":/settings/settings.h:ro \
    -w /work/drone/firmware --user "$(id -u):$(id -g)" \
    -e HOME=/tmp -e IDF_TARGET=esp32 \
    -e IDF_COMPONENT_CACHE_DIR=/opt/esp/root_managed_components \
    espressif/idf:v5.5.7 \
    idf.py -B "$build_dir" -DCLAWCOPTER_PRIVATE_SETTINGS_DIR=/settings build
