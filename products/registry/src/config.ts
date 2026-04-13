import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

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

const BuilderConfigSchema = Schema.Struct({
  command: Schema.Array(Schema.String),
  communityFirebreakInputRef: Schema.Union(Schema.String, Schema.Null),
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
  ),
  builder: BuilderConfigSchema,
  reservedNamespaces: Schema.Array(Schema.Unknown),
})

export type RegistryConfig = Omit<Schema.Schema.Type<typeof RegistryConfigSchema>, "reservedNamespaces"> & {
  auth: RegistryAuthConfig
  builder: Schema.Schema.Type<typeof BuilderConfigSchema>
  reservedNamespaces: ReturnType<typeof validateNamespaceRecord>[]
}

const repositoryRoot = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)))
const builderEntrypointPath = path.join(repositoryRoot, "products", "builder", "src", "main.ts")
const runnerRoot = path.join(repositoryRoot, "products", "runner")

const resolveDefaultBuilderCommand = (): string[] => ["bun", "run", builderEntrypointPath]

const resolveDefaultCommunityFirebreakInputRef = (): string | null => {
  if (!existsSync(path.join(runnerRoot, "flake.nix"))) {
    return null
  }

  return `git+${pathToFileURL(repositoryRoot).toString()}?dir=products/runner`
}

const parsePort = (rawPort: string): number => {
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

  if (rawMode !== "dev-static-token") {
    throw new Error("FIREBREAK_REGISTRY_AUTH_MODE must be none or dev-static-token")
  }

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

const loadReservedNamespaces = (env: Record<string, string | undefined>) => {
  const rawRecords = parseJson<unknown[]>(
    env.FIREBREAK_REGISTRY_RESERVED_NAMESPACES_JSON,
    [],
    "FIREBREAK_REGISTRY_RESERVED_NAMESPACES_JSON",
  )

  return rawRecords.map((entry) => validateNamespaceRecord(entry))
}

const loadBuilderConfig = (env: Record<string, string | undefined>) => {
  const rawCommand = parseJson<unknown[]>(
    env.FIREBREAK_REGISTRY_BUILDER_COMMAND_JSON,
    resolveDefaultBuilderCommand(),
    "FIREBREAK_REGISTRY_BUILDER_COMMAND_JSON",
  )
  const command = Schema.decodeUnknownSync(Schema.Array(Schema.String))(rawCommand)
  if (command.length === 0) {
    throw new Error("FIREBREAK_REGISTRY_BUILDER_COMMAND_JSON must define at least one command segment")
  }

  return Schema.decodeUnknownSync(BuilderConfigSchema)({
    command,
    communityFirebreakInputRef: env.FIREBREAK_REGISTRY_COMMUNITY_FIREBREAK_INPUT_REF
      ?? resolveDefaultCommunityFirebreakInputRef(),
  })
}

export const loadRegistryConfig = (env: Record<string, string | undefined> = Bun.env): RegistryConfig => {
  const candidate = Schema.decodeUnknownSync(RegistryConfigSchema)({
    host: env.FIREBREAK_REGISTRY_HOST ?? "127.0.0.1",
    port: parsePort(env.FIREBREAK_REGISTRY_PORT ?? "3100"),
    stateRoot: env.FIREBREAK_REGISTRY_STATE_ROOT ?? "./var/registry",
    auth: loadAuthConfig(env),
    builder: loadBuilderConfig(env),
    reservedNamespaces: loadReservedNamespaces(env),
  })

  return {
    host: candidate.host,
    port: candidate.port,
    stateRoot: candidate.stateRoot,
    auth: loadAuthConfig(env),
    builder: loadBuilderConfig(env),
    reservedNamespaces: candidate.reservedNamespaces.map((entry) => validateNamespaceRecord(entry)),
  }
}
