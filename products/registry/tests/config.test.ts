import { describe, expect, test } from "bun:test"

import { loadRegistryConfig } from "../src/config"

describe("loadRegistryConfig", () => {
  test("uses Bun-first defaults", () => {
    const config = loadRegistryConfig({})

    expect(config).toEqual({
      host: "127.0.0.1",
      port: 3100,
      stateRoot: "./var/registry",
    })
  })

  test("fails fast on invalid ports", () => {
    expect(() =>
      loadRegistryConfig({
        FIREBREAK_REGISTRY_PORT: "0",
      }),
    ).toThrow("FIREBREAK_REGISTRY_PORT must be an integer between 1 and 65535")
  })
})
