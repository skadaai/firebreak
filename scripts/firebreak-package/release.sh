#!/usr/bin/env sh
set -eu

. "$(dirname -- "$0")/common.sh"

[ "$#" -ge 4 ] && [ "$#" -le 5 ] || firebreak_fail "usage: release.sh <state-root> <package-root> <version> <firebreak-private-key> [signing-key-id]"

state_root=$(firebreak_abs_path "$1")
package_root=$(firebreak_abs_path "$2")
version=$3
firebreak_private_key=$(firebreak_abs_path "$4")
signing_key_id=${5:-trial-firebreak-key}

set -- $(firebreak_detect_host_system)
current_system=$1
current_backend=$2
package_ref=$(firebreak_package_ref "$package_root" "$version")
required_capabilities=$(
  firebreak_package_json_get "$(firebreak_package_metadata_path "$package_root")" requiredCapabilities | node -e '
    const values = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    process.stdout.write(values.join(","));
  '
)

tmp_root=$(mktemp -d)
trap 'rm -rf "$tmp_root"' EXIT INT TERM

node "$firebreak_repo_root/products/builder/bin/firebreak-builder.js" build-package \
  --state-root "$state_root" \
  --system "$current_system" \
  --signing-key "$firebreak_private_key" \
  --signing-key-id "$signing_key_id" \
  "$package_ref" >"$tmp_root/build.json"

node "$firebreak_repo_root/products/builder/bin/firebreak-builder.js" record-validation \
  --state-root "$state_root" \
  --host-system "$current_system" \
  --runtime-backend "$current_backend" \
  --status "${FIREBREAK_TRIAL_VALIDATION_STATUS:-passed}" \
  --required-capabilities "$required_capabilities" \
  --evidence-links "${FIREBREAK_TRIAL_EVIDENCE_LINK:-manual://trial}" \
  "$package_ref" >"$tmp_root/validation.json"

node "$firebreak_repo_root/products/builder/bin/firebreak-builder.js" gate-release \
  --state-root "$state_root" \
  "$package_ref"
