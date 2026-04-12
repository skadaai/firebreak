#!/usr/bin/env sh
set -eu

. "$(dirname -- "$0")/common.sh"

[ "$#" -eq 4 ] || firebreak_fail "usage: init-state.sh <state-root> <namespace> <owner-email> <author-public-key>"

state_root=$(firebreak_abs_path "$1")
namespace=$2
owner_email=$3
author_public_key=$(firebreak_abs_path "$4")

node "$firebreak_repo_root/products/registry/bin/firebreak-registry.js" init \
  --state-root "$state_root"

node "$firebreak_repo_root/products/registry/bin/firebreak-registry.js" create-namespace \
  --state-root "$state_root" \
  --namespace "$namespace" \
  --owner "$owner_email" \
  --public-key "$author_public_key"
