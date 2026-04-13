#!/usr/bin/env bash
set -eu

subcommand=${1:-}
flake_ref=${2:-}

if [ -z "$subcommand" ] || [ -z "$flake_ref" ]; then
  echo "usage: run-flake.sh <nix-subcommand> <flake-ref> [args...]" >&2
  exit 1
fi

shift 2

caller_dir=$PWD
repo_root=$(git rev-parse --show-toplevel)
scratch_root=${FIREBREAK_RUN_FLAKE_TMPDIR:-${XDG_CACHE_HOME:-${HOME:-${TMPDIR:-/tmp}}/.cache}/firebreak/run-flake}
mkdir -p "$scratch_root"
tmp_dir=$(mktemp -d "$scratch_root/export.XXXXXX")
src_dir=$tmp_dir/source

cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT INT TERM

mkdir -p "$src_dir"

(
  cd "$repo_root"
  git ls-files --cached --modified --others --exclude-standard -z |
    while IFS= read -r -d '' path; do
      case "$path" in
        .codex|.codex/*|.claude|.claude/*|.direnv|.direnv/*|.agent-sandbox.env|.agent-sandbox-codex-ssh|.agent-sandbox-codex-ssh/*|result|result/*|*.img|*.socket)
          continue
          ;;
      esac
      if [ ! -e "$path" ] && [ ! -L "$path" ]; then
        continue
      fi
      cp -a --parents -- "$path" "$src_dir"
    done
)

case "$flake_ref" in
  .#*)
    case "$caller_dir" in
      "$repo_root")
        flake_ref="path:$src_dir#${flake_ref#.\#}"
        ;;
      "$repo_root"/*)
        caller_rel=${caller_dir#"$repo_root"/}
        flake_ref="path:$src_dir/$caller_rel#${flake_ref#.\#}"
        ;;
      *)
        echo "relative flake refs require a working directory inside the repository: $caller_dir" >&2
        exit 1
        ;;
    esac
    ;;
  ./*#*)
    flake_path=${flake_ref%%#*}
    flake_attr=${flake_ref#*#}
    flake_ref="path:$src_dir/${flake_path#./}#${flake_attr}"
    ;;
  .)
    case "$caller_dir" in
      "$repo_root")
        flake_ref="path:$src_dir"
        ;;
      "$repo_root"/*)
        caller_rel=${caller_dir#"$repo_root"/}
        flake_ref="path:$src_dir/$caller_rel"
        ;;
      *)
        echo "relative flake refs require a working directory inside the repository: $caller_dir" >&2
        exit 1
        ;;
    esac
    ;;
  ./*)
    flake_ref="path:$src_dir/${flake_ref#./}"
    ;;
esac

exec nix --accept-flake-config --extra-experimental-features 'nix-command flakes' "$subcommand" "$flake_ref" "$@"
