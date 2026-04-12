import { Elysia } from "elysia"

import type { RegistryConfig } from "../config"
import { registryServiceInfo } from "../service-info"

const buildHealthPayload = (config: RegistryConfig) => ({
  status: "ok",
  service: registryServiceInfo.service,
  runtime: registryServiceInfo.runtime,
  framework: registryServiceInfo.framework,
  cacheBackend: registryServiceInfo.cacheBackend,
  metadataBackend: registryServiceInfo.metadataBackend,
  stateRoot: config.stateRoot,
})

export const createRegistryApp = (config: RegistryConfig) =>
  new Elysia({ name: "firebreak-registry" })
    .get("/health", () => buildHealthPayload(config))
    .group("/v1", (app) =>
      app
        .get("/health", () => buildHealthPayload(config))
        .get("/meta", () => ({
          ...registryServiceInfo,
          host: config.host,
          port: config.port,
        })),
    )
