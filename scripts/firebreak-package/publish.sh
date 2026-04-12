#!/usr/bin/env sh
set -eu

. "$(dirname -- "$0")/common.sh"

[ "$#" -ge 5 ] && [ "$#" -le 6 ] || firebreak_fail "usage: publish.sh <state-root> <package-root> <version> <author-email> <author-private-key> [signing-key-id]"

state_root=$(firebreak_abs_path "$1")
package_root=$(firebreak_abs_path "$2")
version=$3
author_email=$4
author_private_key=$(firebreak_abs_path "$5")
signing_key_id=${6:-trial-author-key}

"$firebreak_package_script_dir/write-publish-manifest.sh" "$package_root" "$version" >/dev/null

node "$firebreak_repo_root/products/registry/bin/firebreak-registry.js" publish \
  --state-root "$state_root" \
  --package-root "$package_root" \
  --author "$author_email" \
  --signing-key "$author_private_key" \
  --signing-key-id "$signing_key_id"
