#!/usr/bin/env sh
set -eu

. "$(dirname -- "$0")/common.sh"

[ "$#" -eq 1 ] || firebreak_fail "usage: init-keys.sh <key-root>"

key_root=$(firebreak_abs_path "$1")
mkdir -p "$key_root"

ensure_key_pair() {
  key_prefix=$1
  private_key_path=$key_root/$key_prefix-private.pem
  public_key_path=$key_root/$key_prefix-public.pem

  if [ -e "$private_key_path" ] && [ -e "$public_key_path" ]; then
    printf '%s\n' "reusing $key_prefix keypair in $key_root"
    return
  fi

  if [ -e "$private_key_path" ] || [ -e "$public_key_path" ]; then
    firebreak_fail "partial keypair already exists for $key_prefix under $key_root"
  fi

  node - "$private_key_path" "$public_key_path" <<'EOF'
const crypto = require("node:crypto")
const fs = require("node:fs")

const [privateKeyPath, publicKeyPath] = process.argv.slice(2)
const keyPair = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
})

fs.writeFileSync(privateKeyPath, keyPair.privateKey.export({ format: "pem", type: "pkcs1" }))
fs.writeFileSync(publicKeyPath, keyPair.publicKey.export({ format: "pem", type: "pkcs1" }))
EOF
  printf '%s\n' "created $key_prefix keypair in $key_root"
}

ensure_key_pair author
ensure_key_pair firebreak
