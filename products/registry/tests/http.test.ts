import { describe, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { preparePublication } from "../src/publication-preparation"
import { publishLocalRelease, validateLocalBuildResult } from "../src/release-publication"
import { createRegistryApp } from "../src/http/app"
import { openRegistryStateStore, submitPreparedPublication } from "../src/state-store"
import { writePreparedPublicationSourceBundle } from "../src/source-bundle"

const AUTH_TOKEN = "firebreak-dev-token"
const OUTSIDER_TOKEN = "outsider-dev-token"
const AUTH_CONFIG = {
  mode: "dev-static-token" as const,
  tokens: [
    {
      token: AUTH_TOKEN,
      subject: {
        subjectId: "subject/firebreak-maintainer",
        displayName: "Firebreak Maintainer",
        subjectType: "human" as const,
        organizationIds: ["org/firebreak"],
        roles: ["maintainer"],
      },
    },
    {
      token: OUTSIDER_TOKEN,
      subject: {
        subjectId: "subject/outsider",
        displayName: "Outside Publisher",
        subjectType: "human" as const,
        organizationIds: ["org/outsider"],
        roles: [],
      },
    },
  ],
}

const RESERVED_NAMESPACES = [{
  namespace: "community",
  owner: {
    kind: "organization" as const,
    externalId: "org/firebreak",
  },
  reserved: true,
}]

const UNUSED_BUILDER_CONFIG = {
  command: ["bun", "--version"],
  communityFirebreakInputRef: null,
}

const makeFakeBuilderConfig = () => {
  const root = mkdtempSync(path.join(tmpdir(), "firebreak-registry-http-builder-"))
  const scriptPath = path.join(root, "fake-builder.js")
  const callsPath = path.join(root, "calls.json")

  writeFileSync(
    scriptPath,
    `#!/usr/bin/env node
const fs = require("node:fs")
const [subcommand, publicationPath, sourceBundlePath, ...rest] = process.argv.slice(2)
if (subcommand !== "build-source-bundle") {
  console.error("unexpected builder subcommand:", subcommand)
  process.exit(1)
}
const targetSystemIndex = rest.indexOf("--target-system")
if (targetSystemIndex === -1 || !rest[targetSystemIndex + 1]) {
  console.error("missing --target-system")
  process.exit(1)
}
const preparedPublication = JSON.parse(fs.readFileSync(publicationPath, "utf8"))
fs.writeFileSync(${JSON.stringify(callsPath)}, JSON.stringify({
  subcommand,
  publicationPath,
  sourceBundlePath,
  args: rest,
}, null, 2))
process.stdout.write(JSON.stringify({
  package: preparedPublication.packageVersionRecord.package,
  version: preparedPublication.packageVersionRecord.version,
  targetSystem: rest[targetSystemIndex + 1],
  outputPaths: ["/nix/store/fake-firebreak-example"],
  outputDigests: ["sha256:${"c".repeat(64)}"],
  sourceDigest: preparedPublication.sourceRecord.sourceDigest,
  cache: "attic",
}) + "\\n")
`,
    { mode: 0o755 },
  )

  return {
    builder: {
      command: ["node", scriptPath],
      communityFirebreakInputRef: "git+https://github.com/skadaai/firebreak?dir=products/runner",
    },
    callsPath,
  }
}

const makePackageRoot = () => {
  const packageRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-http-package-"))
  mkdirSync(path.join(packageRoot, "tests"), { recursive: true })
  writeFileSync(path.join(packageRoot, "firebreak.nix"), "{ }\n")
  writeFileSync(path.join(packageRoot, "flake.nix"), "{ }\n")
  writeFileSync(path.join(packageRoot, "tests", "smoke.nix"), "{ }\n")
  writeFileSync(
    path.join(packageRoot, "firebreak.package.json"),
    `${JSON.stringify({
      package: "community/example",
      description: "Example package",
      license: "FSL-1.1-MIT",
      homepage: "https://github.com/firebreak/example",
      channel: "stable",
      requiredCapabilities: ["interactive-console"],
      launch: {
        type: "nix-package",
        description: "Example Firebreak VM",
        packageName: "firebreak-example",
      },
      source: {
        include: [
          "firebreak.nix",
          "firebreak.package.json",
          "flake.nix",
          "tests",
        ],
      },
    }, null, 2)}\n`,
  )

  return packageRoot
}

const createPublishedApp = async () => {
  const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-http-state-"))
  const packageRoot = makePackageRoot()
  const preparedPublication = preparePublication({
    packageRoot,
    version: "0.1.0",
    repositoryUrl: "https://github.com/firebreak/example",
    commit: "abc123def456",
    systems: ["x86_64-linux"],
    hostSystems: ["x86_64-linux"],
  })

  const store = openRegistryStateStore(stateRoot, {
    reservedNamespaces: RESERVED_NAMESPACES,
  })
  store.persistPreparedPublication(submitPreparedPublication(
    preparedPublication,
    "community-maintainers",
    "community-key",
    "signed-publication",
    "2026-04-13T00:00:00Z",
  ))
  store.close()

  await publishLocalRelease({
    stateRoot,
    preparedPublication,
    buildResult: validateLocalBuildResult({
      package: "community/example",
      version: "0.1.0",
      targetSystem: "x86_64-linux",
      outputPaths: ["/nix/store/firebreak-example"],
      outputDigests: [`sha256:${"b".repeat(64)}`],
      sourceDigest: preparedPublication.sourceRecord.sourceDigest,
      cache: "attic",
    }),
  })

  return createRegistryApp({
    host: "127.0.0.1",
    port: 3100,
    stateRoot,
    auth: AUTH_CONFIG,
    builder: UNUSED_BUILDER_CONFIG,
    reservedNamespaces: RESERVED_NAMESPACES,
  })
}

describe("createRegistryApp", () => {
  test("serves an unversioned health route", async () => {
    const app = createRegistryApp({
      host: "127.0.0.1",
      port: 3100,
      stateRoot: "/tmp/firebreak-registry",
      auth: {
        mode: "none",
      },
      builder: UNUSED_BUILDER_CONFIG,
      reservedNamespaces: [],
    })
    const response = await app.handle(new Request("http://firebreak.local/health"))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      status: "ok",
      service: "registry",
      runtime: "bun",
      framework: "elysia",
      cacheBackend: "attic",
      metadataBackend: "sqlite",
      stateRoot: "/tmp/firebreak-registry",
      authMode: "none",
    })
  })

  test("serves versioned metadata", async () => {
    const app = createRegistryApp({
      host: "127.0.0.1",
      port: 3100,
      stateRoot: "/tmp/firebreak-registry",
      auth: {
        mode: "none",
      },
      builder: UNUSED_BUILDER_CONFIG,
      reservedNamespaces: [],
    })
    const response = await app.handle(new Request("http://firebreak.local/v1/meta"))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      service: "registry",
      runtime: "bun",
      framework: "elysia",
      cacheBackend: "attic",
      metadataBackend: "sqlite",
      host: "127.0.0.1",
      port: 3100,
      authMode: "none",
    })
  })

  test("serves published catalog, inspect, and source bundle routes", async () => {
    const app = await createPublishedApp()

    const catalogResponse = await app.handle(new Request("http://firebreak.local/v1/catalog/releases?reference=community/example"))
    expect(catalogResponse.status).toBe(200)
    expect(await catalogResponse.json()).toEqual([expect.objectContaining({
      package: "community/example",
      version: "0.1.0",
      flakeRef: "tarball+http://firebreak.local/v1/packages/community/example/versions/0.1.0/source-bundle.tar.gz",
      sourceBundleUrl: "http://firebreak.local/v1/packages/community/example/versions/0.1.0/source-bundle.tar.gz",
    })])

    const inspectResponse = await app.handle(new Request("http://firebreak.local/v1/packages/community/example"))
    expect(inspectResponse.status).toBe(200)
    expect(await inspectResponse.json()).toEqual(expect.objectContaining({
      package: "community/example",
      version: "0.1.0",
      resolvedLaunch: expect.objectContaining({
        flakeRef: "tarball+http://firebreak.local/v1/packages/community/example/versions/0.1.0/source-bundle.tar.gz",
        sourceBundleUrl: "http://firebreak.local/v1/packages/community/example/versions/0.1.0/source-bundle.tar.gz",
      }),
    }))

    const bundleResponse = await app.handle(new Request("http://firebreak.local/v1/packages/community/example/versions/0.1.0/source-bundle.tar.gz"))
    expect(bundleResponse.status).toBe(200)
    expect(bundleResponse.headers.get("content-type")).toBe("application/gzip")
    expect((await bundleResponse.arrayBuffer()).byteLength).toBeGreaterThan(0)
  })

  test("requires auth for whoami and hosted publication writes", async () => {
    const app = await createPublishedApp()

    const anonymousWhoami = await app.handle(new Request("http://firebreak.local/v1/whoami"))
    expect(anonymousWhoami.status).toBe(401)

    const authenticatedWhoami = await app.handle(new Request("http://firebreak.local/v1/whoami", {
      headers: {
        authorization: `Bearer ${AUTH_TOKEN}`,
      },
    }))
    expect(authenticatedWhoami.status).toBe(200)
    expect(await authenticatedWhoami.json()).toEqual({
      subject: AUTH_CONFIG.tokens[0]!.subject,
      publishNamespaces: ["community"],
    })

    const anonymousPublication = await app.handle(new Request("http://firebreak.local/v1/publications", {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        preparedPublication: {
          packageVersionRecord: {
            package: "community/example",
          },
        },
      }),
    }))
    expect(anonymousPublication.status).toBe(401)
  })

  test("rejects hosted publication into unauthorized namespaces", async () => {
    const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-http-forbidden-state-"))
    const packageRoot = makePackageRoot()
    const preparedPublication = preparePublication({
      packageRoot,
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux"],
      hostSystems: ["x86_64-linux"],
    })

    const app = createRegistryApp({
      host: "127.0.0.1",
      port: 3100,
      stateRoot,
      auth: AUTH_CONFIG,
      builder: UNUSED_BUILDER_CONFIG,
      reservedNamespaces: [],
    })

    const response = await app.handle(new Request("http://firebreak.local/v1/publications", {
      method: "POST",
      headers: {
        authorization: `Bearer ${AUTH_TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        preparedPublication,
      }),
    }))

    expect(response.status).toBe(403)
    expect(await response.text()).toContain("unknown namespace")
  })

  test("allows authorized community publication and rejects outsiders", async () => {
    const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-http-community-state-"))
    const packageRoot = makePackageRoot()
    const preparedPublication = preparePublication({
      packageRoot,
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux"],
      hostSystems: ["x86_64-linux"],
    })

    const app = createRegistryApp({
      host: "127.0.0.1",
      port: 3100,
      stateRoot,
      auth: AUTH_CONFIG,
      builder: UNUSED_BUILDER_CONFIG,
      reservedNamespaces: RESERVED_NAMESPACES,
    })

    const authorizedResponse = await app.handle(new Request("http://firebreak.local/v1/publications", {
      method: "POST",
      headers: {
        authorization: `Bearer ${AUTH_TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        preparedPublication,
      }),
    }))
    expect(authorizedResponse.status).toBe(200)
    expect(await authorizedResponse.json()).toEqual({
      stored: "publication",
      package: "community/example",
      version: "0.1.0",
      submittedBy: "subject/firebreak-maintainer",
    })

    const outsiderResponse = await app.handle(new Request("http://firebreak.local/v1/publications", {
      method: "POST",
      headers: {
        authorization: `Bearer ${OUTSIDER_TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        preparedPublication,
      }),
    }))
    expect(outsiderResponse.status).toBe(403)
    expect(await outsiderResponse.text()).toContain("is not allowed to publish")
  })

  test("builds and publishes hosted releases through the trusted builder", async () => {
    const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-http-trusted-build-state-"))
    const packageRoot = makePackageRoot()
    const preparedPublication = preparePublication({
      packageRoot,
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux"],
      hostSystems: ["x86_64-linux"],
    })
    const fakeBuilder = makeFakeBuilderConfig()
    const sourceBundlePath = path.join(stateRoot, "source-bundle.tar.gz")
    await writePreparedPublicationSourceBundle(preparedPublication, sourceBundlePath)

    const app = createRegistryApp({
      host: "127.0.0.1",
      port: 3100,
      stateRoot,
      auth: AUTH_CONFIG,
      builder: fakeBuilder.builder,
      reservedNamespaces: RESERVED_NAMESPACES,
    })

    const submitResponse = await app.handle(new Request("http://firebreak.local/v1/publications", {
      method: "POST",
      headers: {
        authorization: `Bearer ${AUTH_TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        preparedPublication,
      }),
    }))
    expect(submitResponse.status).toBe(200)

    const form = new FormData()
    form.set("preparedPublication", JSON.stringify(preparedPublication))
    form.set("targetSystem", "x86_64-linux")
    form.set("sourceBundle", new Blob([readFileSync(sourceBundlePath)]), "source-bundle.tar.gz")

    const publishResponse = await app.handle(new Request("http://firebreak.local/v1/releases/trusted-build", {
      method: "POST",
      headers: {
        authorization: `Bearer ${AUTH_TOKEN}`,
      },
      body: form,
    }))

    expect(publishResponse.status).toBe(200)
    expect(await publishResponse.json()).toEqual({
      stored: "release",
      package: "community/example",
      version: "0.1.0",
      status: "published",
      targetSystem: "x86_64-linux",
      sourceBundleDigest: expect.stringMatching(/^sha256:[a-f0-9]{64}$/u),
      missingSystems: [],
    })

    expect(JSON.parse(readFileSync(fakeBuilder.callsPath, "utf8"))).toEqual({
      subcommand: "build-source-bundle",
      publicationPath: expect.any(String),
      sourceBundlePath: expect.any(String),
      args: [
        "--target-system",
        "x86_64-linux",
        "--firebreak-input-ref",
        "git+https://github.com/skadaai/firebreak?dir=products/runner",
      ],
    })
  })
})
