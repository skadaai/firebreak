import { Schema } from "effect"

const RegistryConfigSchema = Schema.Struct({
  host: Schema.String,
  port: Schema.Number,
  stateRoot: Schema.String,
})

export type RegistryConfig = Schema.Schema.Type<typeof RegistryConfigSchema>

const parsePort = (rawPort: string): number => {
  const port = Number.parseInt(rawPort, 10)

  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("FIREBREAK_REGISTRY_PORT must be an integer between 1 and 65535")
  }

  return port
}

export const loadRegistryConfig = (env: Record<string, string | undefined> = Bun.env): RegistryConfig => {
  const candidate = {
    host: env.FIREBREAK_REGISTRY_HOST ?? "127.0.0.1",
    port: parsePort(env.FIREBREAK_REGISTRY_PORT ?? "3100"),
    stateRoot: env.FIREBREAK_REGISTRY_STATE_ROOT ?? "./var/registry",
  }

  return Schema.decodeUnknownSync(RegistryConfigSchema)(candidate)
}
