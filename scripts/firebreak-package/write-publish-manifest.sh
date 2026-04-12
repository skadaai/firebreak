#!/usr/bin/env sh
set -eu

. "$(dirname -- "$0")/common.sh"

[ "$#" -eq 2 ] || firebreak_fail "usage: write-publish-manifest.sh <package-root> <version>"

package_root=$(firebreak_abs_path "$1")
version=$2
metadata_path=$(firebreak_package_metadata_path "$package_root")
manifest_path=$(firebreak_package_manifest_path "$package_root")
recipe_path=$(firebreak_package_recipe_path "$package_root")

[ -f "$metadata_path" ] || firebreak_fail "missing package metadata: $metadata_path"
[ -f "$recipe_path" ] || firebreak_fail "missing package recipe: $recipe_path"

set -- $(firebreak_detect_host_system)
current_system=$1

repo_url=${FIREBREAK_TRIAL_REPOSITORY_URL:-$(firebreak_repo_url_https)}
repo_commit=${FIREBREAK_TRIAL_COMMIT:-$(firebreak_repo_commit)}
systems_csv=${FIREBREAK_TRIAL_SYSTEMS:-$current_system}
host_systems_csv=${FIREBREAK_TRIAL_HOST_SYSTEMS:-$current_system}

node - "$metadata_path" "$manifest_path" "$package_root" "$version" "$repo_url" "$repo_commit" "$systems_csv" "$host_systems_csv" <<'EOF'
const fs = require("node:fs")
const path = require("node:path")

const [
  metadataPath,
  manifestPath,
  packageRoot,
  version,
  repositoryUrl,
  commit,
  systemsCsv,
  hostSystemsCsv,
] = process.argv.slice(2)

const metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8"))
const relativePackageRoot = path.relative(path.dirname(metadataPath), packageRoot) || "."
const sourceInclude = Array.isArray(metadata.source?.include) ? metadata.source.include.slice() : []
if (!sourceInclude.includes("firebreak.publish.json")) {
  sourceInclude.unshift("firebreak.publish.json")
}

const launch = {
  ...metadata.launch,
  flakeRef: `path:${packageRoot}`,
}

const manifest = {
  package: metadata.package,
  version,
  description: metadata.description,
  license: metadata.license,
  homepage: metadata.homepage,
  repositoryUrl,
  commit,
  packageRoot: relativePackageRoot,
  channel: metadata.channel || "stable",
  systems: systemsCsv.split(",").filter(Boolean),
  hostSystems: hostSystemsCsv.split(",").filter(Boolean),
  requiredCapabilities: metadata.requiredCapabilities || [],
  launch,
  source: {
    include: sourceInclude,
  },
}

fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
EOF

printf '%s\n' "$manifest_path"
