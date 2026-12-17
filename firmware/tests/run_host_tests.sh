#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
main_dir="$(cd "$here/../main" && pwd)"
cc="${CC:-gcc}"
out_dir="${TMPDIR:-/tmp}/clawcopter-host-tests"
mkdir -p "$out_dir"

cflags=(
    -std=c11
    -Wall
    -Wextra
    -Werror
    -O2
    -I"$here/stubs"
    -I"$main_dir"
)

run_test() {
    local name="$1"
    shift
    "$cc" "${cflags[@]}" "$@" -o "$out_dir/$name"
    "$out_dir/$name"
}

run_test test_nvs_recovery \
    "$here/test_nvs_recovery.c" \
    "$main_dir/app_nvs.c"
run_test test_gateway_recovery \
    "$here/test_gateway_recovery.c" \
    "$main_dir/gateway_recovery.c"
run_test test_wifi_recovery \
    "$here/test_wifi_recovery.c" \
    "$main_dir/wifi_recovery.c"
run_test test_sim_deadline \
    "$here/test_sim_deadline.c" \
    "$main_dir/sim_deadline.c"

echo "firmware host tests: PASS"
