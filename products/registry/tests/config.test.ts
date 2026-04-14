import { describe, expect, test } from "bun:test"

import { loadRegistryConfig } from "../src/config"

describe("loadRegistryConfig", () => {
  test("uses Bun-first defaults", () => {
    const config = loadRegistryConfig({})

    expect(config).toEqual({
      host: "127.0.0.1",
      port: 3100,
      stateRoot: "./var/registry",
      auth: {
        mode: "none",
      },
      reservedNamespaces: [],
    })
  })

  test("fails fast on invalid ports", () => {
    expect(() =>
      loadRegistryConfig({
        FIREBREAK_REGISTRY_PORT: "0",
      }),
    ).toThrow("FIREBREAK_REGISTRY_PORT must be an integer between 1 and 65535")

    expect(() =>
      loadRegistryConfig({
        FIREBREAK_REGISTRY_PORT: "3100abc",
      }),
    ).toThrow("FIREBREAK_REGISTRY_PORT must be an integer between 1 and 65535")
  })

  test("loads dev static tokens and reserved namespaces", () => {
    const config = loadRegistryConfig({
      FIREBREAK_REGISTRY_AUTH_MODE: "dev-static-token",
      FIREBREAK_REGISTRY_DEV_TOKENS_JSON: JSON.stringify([{
        token: "dev-token",
        subject: {
          subjectId: "subject/firebreak-maintainer",
          displayName: "Firebreak Maintainer",
          subjectType: "human",
          organizationIds: ["org/firebreak"],
          roles: ["maintainer"],
        },
      }]),
      FIREBREAK_REGISTRY_RESERVED_NAMESPACES_JSON: JSON.stringify([{
        namespace: "community",
        owner: {
          kind: "organization",
          externalId: "org/firebreak",
        },
        reserved: true,
      }]),
    })

    expect(config.auth).toEqual({
      mode: "dev-static-token",
      tokens: [{
        token: "dev-token",
        subject: {
          subjectId: "subject/firebreak-maintainer",
          displayName: "Firebreak Maintainer",
          subjectType: "human",
          organizationIds: ["org/firebreak"],
          roles: ["maintainer"],
        },
      }],
    })
    expect(config.reservedNamespaces).toEqual([{
      namespace: "community",
      owner: {
        kind: "organization",
        externalId: "org/firebreak",
      },
      reserved: true,
    }])
  })

  test("loads zitadel auth config", () => {
    const config = loadRegistryConfig({
      FIREBREAK_REGISTRY_AUTH_MODE: "zitadel",
      FIREBREAK_ZITADEL_ISSUER: "https://firebreak.zitadel.cloud",
      FIREBREAK_ZITADEL_PROJECT_ID: "278686723194769025",
      FIREBREAK_ZITADEL_CLI_CLIENT_ID: "firebreak-cli",
      FIREBREAK_ZITADEL_INTROSPECTION_CLIENT_ID: "registry-api",
      FIREBREAK_ZITADEL_INTROSPECTION_CLIENT_SECRET: "super-secret",
    })

    expect(config.auth).toEqual({
      mode: "zitadel",
      issuer: "https://firebreak.zitadel.cloud",
      projectId: "278686723194769025",
      cliClientId: "firebreak-cli",
      introspectionClientId: "registry-api",
      introspectionClientSecret: "super-secret",
    })
  })

  test("fails fast when zitadel auth config is incomplete", () => {
    expect(() =>
      loadRegistryConfig({
        FIREBREAK_REGISTRY_AUTH_MODE: "zitadel",
        FIREBREAK_ZITADEL_PROJECT_ID: "278686723194769025",
        FIREBREAK_ZITADEL_CLI_CLIENT_ID: "firebreak-cli",
        FIREBREAK_ZITADEL_INTROSPECTION_CLIENT_ID: "registry-api",
        FIREBREAK_ZITADEL_INTROSPECTION_CLIENT_SECRET: "super-secret",
      }),
    ).toThrow("FIREBREAK_ZITADEL_ISSUER is required when auth mode is zitadel")
  })
})
