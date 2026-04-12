#!/usr/bin/env sh
set -eu

. "$(dirname -- "$0")/common.sh"

[ "$#" -eq 5 ] || firebreak_fail "usage: trial-flow.sh <state-root> <key-root> <package-root> <version> <owner-email>"

state_root=$1
key_root=$2
package_root=$3
version=$4
owner_email=$5
namespace=$(firebreak_package_json_get "$(firebreak_package_metadata_path "$package_root")" package | cut -d/ -f1)

"$firebreak_package_script_dir/init-keys.sh" "$key_root"
"$firebreak_package_script_dir/init-state.sh" "$state_root" "$namespace" "$owner_email" "$(firebreak_abs_path "$key_root")/author-public.pem"
"$firebreak_package_script_dir/publish.sh" "$state_root" "$package_root" "$version" "$owner_email" "$(firebreak_abs_path "$key_root")/author-private.pem"
"$firebreak_package_script_dir/release.sh" "$state_root" "$package_root" "$version" "$(firebreak_abs_path "$key_root")/firebreak-private.pem"
