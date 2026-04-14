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
const BUILDER_TOKEN = "builder-dev-token"
const SECOND_BUILDER_TOKEN = "builder-dev-token-2"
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
    {
      token: BUILDER_TOKEN,
      subject: {
        subjectId: "subject/firebreak-builder",
        displayName: "Firebreak Builder",
        subjectType: "service-account" as const,
        organizationIds: ["org/firebreak"],
        roles: ["builder"],
      },
    },
    {
      token: SECOND_BUILDER_TOKEN,
      subject: {
        subjectId: "subject/firebreak-builder-2",
        displayName: "Firebreak Builder Two",
        subjectType: "service-account" as const,
        organizationIds: ["org/firebreak"],
        roles: ["builder"],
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
      auth: {
        mode: "none",
        login: null,
      },
    })
  })

  test("publishes Zitadel login hints through metadata", async () => {
    const app = createRegistryApp({
      host: "127.0.0.1",
      port: 3100,
      stateRoot: "/tmp/firebreak-registry",
      auth: {
        mode: "zitadel",
        issuer: "https://firebreak.zitadel.cloud",
        projectId: "278686723194769025",
        cliClientId: "firebreak-cli",
        introspectionClientId: "registry-api",
        introspectionClientSecret: "super-secret",
      },
      reservedNamespaces: [],
    })
    const response = await app.handle(new Request("http://firebreak.local/v1/meta"))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(expect.objectContaining({
      authMode: "zitadel",
      auth: {
        mode: "zitadel",
        login: {
          provider: "zitadel",
          issuer: "https://firebreak.zitadel.cloud",
          clientId: "firebreak-cli",
          deviceAuthorizationEndpoint: "https://firebreak.zitadel.cloud/oauth/v2/device_authorization",
          tokenEndpoint: "https://firebreak.zitadel.cloud/oauth/v2/token",
          scopes: [
            "openid",
            "profile",
            "email",
            "urn:zitadel:iam:org:project:id:278686723194769025:aud",
            "urn:zitadel:iam:org:project:id:278686723194769025:roles",
          ],
        },
      },
    }))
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

  test("creates, claims, and completes hosted build submissions", async () => {
    const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-http-build-submission-state-"))
    const packageRoot = makePackageRoot()
    const preparedPublication = preparePublication({
      packageRoot,
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux"],
      hostSystems: ["x86_64-linux"],
    })
    const sourceBundlePath = path.join(stateRoot, "source-bundle.tar.gz")
    await writePreparedPublicationSourceBundle(preparedPublication, sourceBundlePath)

    const app = createRegistryApp({
      host: "127.0.0.1",
      port: 3100,
      stateRoot,
      auth: AUTH_CONFIG,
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

    const createResponse = await app.handle(new Request("http://firebreak.local/v1/build-submissions", {
      method: "POST",
      headers: {
        authorization: `Bearer ${AUTH_TOKEN}`,
      },
      body: form,
    }))
    expect(createResponse.status).toBe(200)
    const createdSubmission = await createResponse.json() as {
      submissionId: string
      package: string
      version: string
      sourceDigest: string
      sourceBundleDigest: string
      targetSystem: string
      status: string
      submittedBy: string
      claimedBy: string | null
      createdAt: string
      updatedAt: string
      failureReason: string | null
    }
    expect(createdSubmission).toEqual({
      submissionId: expect.any(String),
      package: "community/example",
      version: "0.1.0",
      sourceDigest: preparedPublication.sourceRecord.sourceDigest,
      sourceBundleDigest: expect.stringMatching(/^sha256:[a-f0-9]{64}$/u),
      targetSystem: "x86_64-linux",
      status: "submitted",
      submittedBy: "subject/firebreak-maintainer",
      claimedBy: null,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      failureReason: null,
    })

    const statusResponse = await app.handle(new Request(`http://firebreak.local/v1/build-submissions/${createdSubmission.submissionId}`, {
      headers: {
        authorization: `Bearer ${AUTH_TOKEN}`,
      },
    }))
    expect(statusResponse.status).toBe(200)
    expect(await statusResponse.json()).toEqual(createdSubmission)

    const claimResponse = await app.handle(new Request("http://firebreak.local/v1/build-submissions/claim-next", {
      method: "POST",
      headers: {
        authorization: `Bearer ${BUILDER_TOKEN}`,
      },
    }))
    expect(claimResponse.status).toBe(200)
    const claimPayload = await claimResponse.json() as {
      submission: {
        submissionId: string
        status: string
        claimedBy: string | null
      }
      preparedPublication: unknown
      sourceBundleUrl: string
    }
    expect(claimPayload).toEqual({
      submission: expect.objectContaining({
        submissionId: createdSubmission.submissionId,
        status: "running",
        claimedBy: "subject/firebreak-builder",
      }),
      preparedPublication,
      sourceBundleUrl: `http://firebreak.local/v1/build-submissions/${createdSubmission.submissionId}/source-bundle.tar.gz`,
    })

    const builderBundleResponse = await app.handle(new Request(claimPayload.sourceBundleUrl, {
      headers: {
        authorization: `Bearer ${BUILDER_TOKEN}`,
      },
    }))
    expect(builderBundleResponse.status).toBe(200)
    expect((await builderBundleResponse.arrayBuffer()).byteLength).toBeGreaterThan(0)

    const outsiderBuilderBundleResponse = await app.handle(new Request(claimPayload.sourceBundleUrl, {
      headers: {
        authorization: `Bearer ${SECOND_BUILDER_TOKEN}`,
      },
    }))
    expect(outsiderBuilderBundleResponse.status).toBe(403)

    const completionResponse = await app.handle(new Request(`http://firebreak.local/v1/build-submissions/${createdSubmission.submissionId}/complete`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${BUILDER_TOKEN}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        status: "published",
        buildResult: {
          package: "community/example",
          version: "0.1.0",
          targetSystem: "x86_64-linux",
          outputPaths: ["/nix/store/fake-firebreak-example"],
          outputDigests: [`sha256:${"c".repeat(64)}`],
          sourceDigest: preparedPublication.sourceRecord.sourceDigest,
          cache: "attic",
          cachePublicationState: "published",
        },
      }),
    }))

    expect(completionResponse.status).toBe(200)
    expect(await completionResponse.json()).toEqual({
      submission: expect.objectContaining({
        submissionId: createdSubmission.submissionId,
        status: "published",
        claimedBy: "subject/firebreak-builder",
      }),
      release: {
        stored: "release",
        package: "community/example",
        version: "0.1.0",
        status: "published",
        targetSystem: "x86_64-linux",
        sourceBundleDigest: expect.stringMatching(/^sha256:[a-f0-9]{64}$/u),
        missingSystems: [],
      },
    })
  })
})
