#!/usr/bin/env sh
set -eu

firebreak_package_script_dir=$(
  CDPATH='' cd -- "$(dirname -- "$0")" && pwd
)
firebreak_repo_root=$(
  CDPATH='' cd -- "$firebreak_package_script_dir/../.." && pwd
)

firebreak_fail() {
  printf '%s\n' "firebreak-package: $1" >&2
  exit 1
}

firebreak_require_command() {
  command -v "$1" >/dev/null 2>&1 || firebreak_fail "required command not found: $1"
}

firebreak_abs_path() {
  target_path=$1
  if [ -d "$target_path" ]; then
    CDPATH='' cd -- "$target_path" && pwd
    return
  fi

  target_dir=$(dirname -- "$target_path")
  target_name=$(basename -- "$target_path")
  printf '%s/%s\n' "$(
    CDPATH='' cd -- "$target_dir" && pwd
  )" "$target_name"
}

firebreak_package_metadata_path() {
  printf '%s/firebreak.package.json\n' "$(firebreak_abs_path "$1")"
}

firebreak_package_manifest_path() {
  printf '%s/firebreak.publish.json\n' "$(firebreak_abs_path "$1")"
}

firebreak_package_recipe_path() {
  printf '%s/firebreak.nix\n' "$(firebreak_abs_path "$1")"
}

firebreak_package_json_get() {
  json_file=$1
  json_path=$2
  node - "$json_file" "$json_path" <<'EOF'
const fs = require("node:fs")

const [jsonFile, jsonPath] = process.argv.slice(2)
const data = JSON.parse(fs.readFileSync(jsonFile, "utf8"))
let current = data
for (const segment of jsonPath.split(".")) {
  if (!segment) {
    continue
  }
  if (current === null || current === undefined || !Object.prototype.hasOwnProperty.call(current, segment)) {
    process.exit(2)
  }
  current = current[segment]
}

if (typeof current === "string") {
  process.stdout.write(current)
} else {
  process.stdout.write(JSON.stringify(current))
}
EOF
}

firebreak_repo_commit() {
  git -C "$firebreak_repo_root" rev-parse HEAD
}

firebreak_repo_url_https() {
  remote_url=${FIREBREAK_TRIAL_REPOSITORY_URL:-$(git -C "$firebreak_repo_root" remote get-url origin)}
  case "$remote_url" in
    https://*)
      printf '%s\n' "$remote_url"
      ;;
    git@github.com:*)
      printf '%s\n' "$remote_url" | sed -E 's#git@github.com:([^/]+)/(.*)\.git#https://github.com/\1/\2.git#'
      ;;
    *)
      firebreak_fail "unsupported git remote URL for public provenance: $remote_url"
      ;;
  esac
}

firebreak_detect_host_system() {
  kernel_name=$(uname -s)
  machine_name=$(uname -m)
  case "$kernel_name-$machine_name" in
    Linux-x86_64)
      printf '%s\n' "x86_64-linux cloud-hypervisor"
      ;;
    Linux-aarch64|Linux-arm64)
      printf '%s\n' "aarch64-linux cloud-hypervisor"
      ;;
    Darwin-arm64)
      printf '%s\n' "aarch64-darwin vfkit"
      ;;
    *)
      firebreak_fail "unsupported host system: $kernel_name-$machine_name"
      ;;
  esac
}

firebreak_package_ref() {
  metadata_path=$(firebreak_package_metadata_path "$1")
  version=$2
  printf '%s@%s\n' "$(firebreak_package_json_get "$metadata_path" package)" "$version"
}
