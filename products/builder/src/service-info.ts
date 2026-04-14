export const builderServiceInfo = {
  service: "builder",
  runtime: "bun",
  artifactCache: "attic",
  metadataSource: "registry-release",
} as const

export type BuilderServiceInfo = typeof builderServiceInfo
