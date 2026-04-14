import { Schema } from "effect"

import { validateNamespaceRecord } from "./namespace-records"
import type { RegistryAuthConfig } from "./auth"

const DevStaticTokenSubjectSchema = Schema.Struct({
  subjectId: Schema.String,
  displayName: Schema.String,
  subjectType: Schema.Literal("human", "service-account"),
  organizationIds: Schema.Array(Schema.String),
  roles: Schema.Array(Schema.String),
})

const DevStaticTokenEntrySchema = Schema.Struct({
  token: Schema.String,
  subject: DevStaticTokenSubjectSchema,
})

const RegistryConfigSchema = Schema.Struct({
  host: Schema.String,
  port: Schema.Number,
  stateRoot: Schema.String,
  auth: Schema.Union(
    Schema.Struct({
      mode: Schema.Literal("none"),
    }),
    Schema.Struct({
      mode: Schema.Literal("dev-static-token"),
      tokens: Schema.Array(DevStaticTokenEntrySchema),
    }),
    Schema.Struct({
      mode: Schema.Literal("zitadel"),
      issuer: Schema.String,
      projectId: Schema.String,
      cliClientId: Schema.String,
      introspectionClientId: Schema.String,
      introspectionClientSecret: Schema.String,
    }),
  ),
  reservedNamespaces: Schema.Array(Schema.Unknown),
})

export type RegistryConfig = Omit<Schema.Schema.Type<typeof RegistryConfigSchema>, "reservedNamespaces"> & {
  auth: RegistryAuthConfig
  reservedNamespaces: ReturnType<typeof validateNamespaceRecord>[]
}

const parsePort = (rawPort: string): number => {
  if (!/^\d+$/u.test(rawPort)) {
    throw new Error("FIREBREAK_REGISTRY_PORT must be an integer between 1 and 65535")
  }

  const port = Number.parseInt(rawPort, 10)

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("FIREBREAK_REGISTRY_PORT must be an integer between 1 and 65535")
  }

  return port
}

const parseJson = <T>(rawValue: string | undefined, fallback: T, label: string): T => {
  if (!rawValue) {
    return fallback
  }

  try {
    return JSON.parse(rawValue) as T
  } catch (error) {
    throw new Error(`${label} must be valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
}

const loadAuthConfig = (env: Record<string, string | undefined>): RegistryAuthConfig => {
  const rawMode = env.FIREBREAK_REGISTRY_AUTH_MODE ?? "none"

  if (rawMode === "none") {
    return { mode: "none" }
  }

  if (rawMode === "dev-static-token") {
    const rawTokens = parseJson<unknown[]>(
      env.FIREBREAK_REGISTRY_DEV_TOKENS_JSON,
      [],
      "FIREBREAK_REGISTRY_DEV_TOKENS_JSON",
    )
    const tokens = Schema.decodeUnknownSync(Schema.Array(DevStaticTokenEntrySchema))(rawTokens)
    if (tokens.length === 0) {
      throw new Error("FIREBREAK_REGISTRY_DEV_TOKENS_JSON must define at least one token when auth mode is dev-static-token")
    }

    return {
      mode: "dev-static-token",
      tokens: tokens.map((entry) => ({
        token: entry.token,
        subject: {
          subjectId: entry.subject.subjectId,
          displayName: entry.subject.displayName,
          subjectType: entry.subject.subjectType,
          organizationIds: [...entry.subject.organizationIds],
          roles: [...entry.subject.roles],
        },
      })),
    }
  }

  if (rawMode === "zitadel") {
    const issuer = env.FIREBREAK_ZITADEL_ISSUER?.trim()
    const projectId = env.FIREBREAK_ZITADEL_PROJECT_ID?.trim()
    const cliClientId = env.FIREBREAK_ZITADEL_CLI_CLIENT_ID?.trim()
    const introspectionClientId = env.FIREBREAK_ZITADEL_INTROSPECTION_CLIENT_ID?.trim()
    const introspectionClientSecret = env.FIREBREAK_ZITADEL_INTROSPECTION_CLIENT_SECRET?.trim()

    if (!issuer) {
      throw new Error("FIREBREAK_ZITADEL_ISSUER is required when auth mode is zitadel")
    }
    if (!projectId) {
      throw new Error("FIREBREAK_ZITADEL_PROJECT_ID is required when auth mode is zitadel")
    }
    if (!cliClientId) {
      throw new Error("FIREBREAK_ZITADEL_CLI_CLIENT_ID is required when auth mode is zitadel")
    }
    if (!introspectionClientId) {
      throw new Error("FIREBREAK_ZITADEL_INTROSPECTION_CLIENT_ID is required when auth mode is zitadel")
    }
    if (!introspectionClientSecret) {
      throw new Error("FIREBREAK_ZITADEL_INTROSPECTION_CLIENT_SECRET is required when auth mode is zitadel")
    }

    return {
      mode: "zitadel",
      issuer,
      projectId,
      cliClientId,
      introspectionClientId,
      introspectionClientSecret,
    }
  }

  throw new Error("FIREBREAK_REGISTRY_AUTH_MODE must be none, dev-static-token, or zitadel")
}

const loadReservedNamespaces = (env: Record<string, string | undefined>) => {
  const rawRecords = parseJson<unknown[]>(
    env.FIREBREAK_REGISTRY_RESERVED_NAMESPACES_JSON,
    [],
    "FIREBREAK_REGISTRY_RESERVED_NAMESPACES_JSON",
  )

  return rawRecords.map((entry) => validateNamespaceRecord(entry))
}

export const loadRegistryConfig = (env: Record<string, string | undefined> = Bun.env): RegistryConfig => {
  const candidate = Schema.decodeUnknownSync(RegistryConfigSchema)({
    host: env.FIREBREAK_REGISTRY_HOST ?? "127.0.0.1",
    port: parsePort(env.FIREBREAK_REGISTRY_PORT ?? "3100"),
    stateRoot: env.FIREBREAK_REGISTRY_STATE_ROOT ?? "./var/registry",
    auth: loadAuthConfig(env),
    reservedNamespaces: loadReservedNamespaces(env),
  })

  return {
    host: candidate.host,
    port: candidate.port,
    stateRoot: candidate.stateRoot,
    auth: loadAuthConfig(env),
    reservedNamespaces: candidate.reservedNamespaces.map((entry) => validateNamespaceRecord(entry)),
  }
}
