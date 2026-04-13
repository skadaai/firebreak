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
      builder: {
        command: ["bun", "run", expect.stringContaining("/products/builder/src/main.ts")],
        communityFirebreakInputRef: expect.stringContaining("?dir=products/runner"),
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
      FIREBREAK_REGISTRY_BUILDER_COMMAND_JSON: JSON.stringify(["node", "/tmp/firebreak-builder.js"]),
      FIREBREAK_REGISTRY_COMMUNITY_FIREBREAK_INPUT_REF: "git+https://github.com/skadaai/firebreak?dir=products/runner",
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
    expect(config.builder.command).toEqual(["node", "/tmp/firebreak-builder.js"])
    expect(config.builder.communityFirebreakInputRef).toBe("git+https://github.com/skadaai/firebreak?dir=products/runner")
    expect(config.reservedNamespaces).toEqual([{
      namespace: "community",
      owner: {
        kind: "organization",
        externalId: "org/firebreak",
      },
      reserved: true,
    }])
  })
})
