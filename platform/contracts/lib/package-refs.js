const {
  expectNonEmptyString,
} = require("./assertions")

const EXPLICIT_SOURCE_PREFIXES = [
  "github:",
  "git+https://",
  "git+ssh://",
  "gitlab:",
  "sourcehut:",
  "hg+",
  "tarball+",
  "file+",
]

const PATH_PREFIXES = [
  "./",
  "../",
  "/",
  "path:",
]

const PACKAGE_REF_PATTERN = /^(?<scope>[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)\/(?<name>[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)(?:@(?<version>[^+]+))?(?:\+sha256:(?<digest>[a-f0-9]{64}))?$/u

const classifyReference = (rawReference) => {
  const reference = expectNonEmptyString(rawReference, "reference")

  if (PATH_PREFIXES.some((prefix) => reference.startsWith(prefix))) {
    return {
      kind: "path",
      reference,
    }
  }

  if (EXPLICIT_SOURCE_PREFIXES.some((prefix) => reference.startsWith(prefix))) {
    return {
      kind: "source",
      reference,
    }
  }

  const match = PACKAGE_REF_PATTERN.exec(reference)
  if (match) {
    return {
      kind: "package",
      reference,
      scope: match.groups.scope,
      name: match.groups.name,
      package: `${match.groups.scope}/${match.groups.name}`,
      version: match.groups.version || null,
      digest: match.groups.digest ? `sha256:${match.groups.digest}` : null,
    }
  }

  throw new Error(
    "reference must be an explicit local path, an explicit VCS source, or a canonical scope/name package reference"
  )
}

const parsePackageReference = (rawReference) => {
  const parsedReference = classifyReference(rawReference)
  if (parsedReference.kind !== "package") {
    throw new Error("reference is not a canonical Firebreak package reference")
  }

  return parsedReference
}

const formatPackageReference = ({
  packageName,
  version = null,
  digest = null,
}) => {
  const parsedPackage = parsePackageReference(packageName)
  let reference = parsedPackage.package

  if (version !== null) {
    reference += `@${expectNonEmptyString(version, "version")}`
  }

  if (digest !== null) {
    const normalizedDigest = expectNonEmptyString(digest, "digest")
    if (!/^sha256:[a-f0-9]{64}$/u.test(normalizedDigest)) {
      throw new Error("digest must use sha256:<64 hex chars>")
    }
    reference += `+${normalizedDigest}`
  }

  return reference
}

module.exports = {
  classifyReference,
  formatPackageReference,
  parsePackageReference,
}
