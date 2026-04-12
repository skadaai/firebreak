import { describe, expect, test } from "bun:test"

import { createRegistryApp } from "../src/http/app"

const app = createRegistryApp({
  host: "127.0.0.1",
  port: 3100,
  stateRoot: "/tmp/firebreak-registry",
})

describe("createRegistryApp", () => {
  test("serves an unversioned health route", async () => {
    const response = await app.handle(new Request("http://firebreak.local/health"))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      status: "ok",
      service: "registry",
      runtime: "bun",
      framework: "elysia",
      cacheBackend: "attic",
      metadataBackend: "postgres",
      stateRoot: "/tmp/firebreak-registry",
    })
  })

  test("serves versioned metadata", async () => {
    const response = await app.handle(new Request("http://firebreak.local/v1/meta"))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      service: "registry",
      runtime: "bun",
      framework: "elysia",
      cacheBackend: "attic",
      metadataBackend: "postgres",
      host: "127.0.0.1",
      port: 3100,
    })
  })
})
