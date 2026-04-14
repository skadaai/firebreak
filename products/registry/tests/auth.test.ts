import { describe, expect, test } from "bun:test"

import {
  createRegistryAuthProvider,
  RegistryAuthenticationError,
} from "../src/auth"

describe("createRegistryAuthProvider", () => {
  test("authenticates Zitadel opaque tokens through introspection", async () => {
    const requests: Array<{
      url: string
      authorization: string | null
      contentType: string | null
      body: string
    }> = []
    const provider = createRegistryAuthProvider({
      mode: "zitadel",
      issuer: "https://firebreak.zitadel.cloud/",
      projectId: "278686723194769025",
      cliClientId: "firebreak-cli",
      introspectionClientId: "registry-api",
      introspectionClientSecret: "super-secret",
    }, {
      fetchImpl: async (input, init) => {
        requests.push({
          url: String(input),
          authorization: init?.headers instanceof Headers
            ? init.headers.get("authorization")
            : Array.isArray(init?.headers)
              ? new Headers(init.headers).get("authorization")
              : new Headers(init?.headers).get("authorization"),
          contentType: init?.headers instanceof Headers
            ? init.headers.get("content-type")
            : Array.isArray(init?.headers)
              ? new Headers(init.headers).get("content-type")
              : new Headers(init?.headers).get("content-type"),
          body: init?.body instanceof URLSearchParams ? init.body.toString() : String(init?.body ?? ""),
        })

        return new Response(JSON.stringify({
          active: true,
          sub: "278686723194769026",
          aud: ["278686723194769025"],
          username: "alice",
          "urn:zitadel:iam:user:resourceowner:id": "org/firebreak",
          "urn:zitadel:iam:org:project:278686723194769025:roles": {
            maintainer: {
              "278686723194769030": "firebreak.zitadel.cloud",
            },
            publisher: {
              "278686723194769031": "firebreak.zitadel.cloud",
            },
          },
        }))
      },
    })

    const subject = await provider.authenticateRequest(new Request("http://firebreak.local/v1/whoami", {
      headers: {
        authorization: "Bearer opaque-user-token",
      },
    }))

    expect(subject).toEqual({
      subjectId: "278686723194769026",
      displayName: "alice",
      subjectType: "human",
      organizationIds: ["org/firebreak"],
      roles: ["maintainer", "publisher"],
    })
    expect(requests).toEqual([{
      url: "https://firebreak.zitadel.cloud/oauth/v2/introspect",
      authorization: `Basic ${Buffer.from("registry-api:super-secret", "utf8").toString("base64")}`,
      contentType: "application/x-www-form-urlencoded",
      body: "token=opaque-user-token",
    }])
  })

  test("returns null for inactive Zitadel tokens", async () => {
    const provider = createRegistryAuthProvider({
      mode: "zitadel",
      issuer: "https://firebreak.zitadel.cloud",
      projectId: "278686723194769025",
      cliClientId: "firebreak-cli",
      introspectionClientId: "registry-api",
      introspectionClientSecret: "super-secret",
    }, {
      fetchImpl: async () => new Response(JSON.stringify({
        active: false,
      })),
    })

    const subject = await provider.authenticateRequest(new Request("http://firebreak.local/v1/whoami", {
      headers: {
        authorization: "Bearer inactive-token",
      },
    }))

    expect(subject).toBeNull()
  })

  test("fails closed when the Firebreak project audience is missing", async () => {
    const provider = createRegistryAuthProvider({
      mode: "zitadel",
      issuer: "https://firebreak.zitadel.cloud",
      projectId: "278686723194769025",
      cliClientId: "firebreak-cli",
      introspectionClientId: "registry-api",
      introspectionClientSecret: "super-secret",
    }, {
      fetchImpl: async () => new Response(JSON.stringify({
        active: true,
        sub: "278686723194769026",
        aud: ["some-other-project"],
      })),
    })

    await expect(provider.authenticateRequest(new Request("http://firebreak.local/v1/whoami", {
      headers: {
        authorization: "Bearer wrong-audience",
      },
    }))).rejects.toThrow("zitadel token audience does not include the Firebreak registry project")
  })

  test("surfaces Zitadel backend outages as auth backend failures", async () => {
    const provider = createRegistryAuthProvider({
      mode: "zitadel",
      issuer: "https://firebreak.zitadel.cloud",
      projectId: "278686723194769025",
      cliClientId: "firebreak-cli",
      introspectionClientId: "registry-api",
      introspectionClientSecret: "super-secret",
    }, {
      fetchImpl: async () => {
        throw new Error("connection refused")
      },
    })

    try {
      await provider.authenticateRequest(new Request("http://firebreak.local/v1/whoami", {
        headers: {
          authorization: "Bearer outage-token",
        },
      }))
      throw new Error("expected provider to throw on Zitadel outage")
    } catch (error) {
      expect(error).toBeInstanceOf(RegistryAuthenticationError)
      expect(error).toMatchObject({
        name: "RegistryAuthenticationError",
        message: "zitadel introspection request failed: connection refused",
        statusCode: 503,
      })
    }
  })

  test("accepts bearer authorization casing and extra whitespace", async () => {
    const provider = createRegistryAuthProvider({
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

    const subject = await provider.authenticateRequest(new Request("http://firebreak.local/v1/whoami", {
      headers: {
        authorization: "bearer   dev-token   ",
      },
    }))

    expect(subject?.subjectId).toBe("subject/firebreak-maintainer")
  })
})
