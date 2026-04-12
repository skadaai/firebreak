export const registryServiceInfo = {
  service: "registry",
  runtime: "bun",
  framework: "elysia",
  cacheBackend: "attic",
  metadataBackend: "postgres",
} as const

export type RegistryServiceInfo = typeof registryServiceInfo
