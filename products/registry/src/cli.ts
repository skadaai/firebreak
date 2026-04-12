import { loadRegistryConfig } from "./config"
import { createRegistryApp } from "./http/app"
import { preparePublication } from "./publication-preparation"
import { registryServiceInfo } from "./service-info"

type RegistryIo = {
  stdout: (line: string) => void
  stderr: (line: string) => void
}

type RegistryCommand =
  | { kind: "doctor" }
  | {
      kind: "prepare-publication"
      packageRoot: string
      version: string
      repositoryUrl: string
      commit: string
      systems: string[]
      hostSystems: string[]
    }
  | { kind: "serve" }

const usage = [
  "usage:",
  "  firebreak-registry doctor",
  "  firebreak-registry serve",
  "  firebreak-registry prepare-publication <path> --version <version> --repository-url <https-url> --commit <commit> --system <system> [--system <system> ...] --host-system <system> [--host-system <system> ...]",
].join("\n")

const defaultIo: RegistryIo = {
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: (line) => process.stderr.write(`${line}\n`),
}

export const parseRegistryCommand = (argv: readonly string[]): RegistryCommand => {
  const [subcommand, ...rest] = argv

  switch (subcommand) {
    case "doctor":
      if (rest.length > 0) {
        throw new Error(usage)
      }
      return { kind: "doctor" }
    case "prepare-publication": {
      const mutableArgs = [...rest]
      const packageRoot = mutableArgs.shift()

      if (!packageRoot) {
        throw new Error("prepare-publication requires a package root path")
      }

      const systems: string[] = []
      const hostSystems: string[] = []
      let version: string | null = null
      let repositoryUrl: string | null = null
      let commit: string | null = null

      while (mutableArgs.length > 0) {
        const token = mutableArgs.shift()!
        const value = mutableArgs.shift()

        if (!value || value.startsWith("--")) {
          throw new Error(`${token} requires a value`)
        }

        switch (token) {
          case "--version":
            version = value
            break
          case "--repository-url":
            repositoryUrl = value
            break
          case "--commit":
            commit = value
            break
          case "--system":
            systems.push(value)
            break
          case "--host-system":
            hostSystems.push(value)
            break
          default:
            throw new Error(usage)
        }
      }

      if (!version) {
        throw new Error("--version is required")
      }
      if (!repositoryUrl) {
        throw new Error("--repository-url is required")
      }
      if (!commit) {
        throw new Error("--commit is required")
      }
      if (systems.length === 0) {
        throw new Error("at least one --system is required")
      }
      if (hostSystems.length === 0) {
        throw new Error("at least one --host-system is required")
      }

      return {
        kind: "prepare-publication",
        packageRoot,
        version,
        repositoryUrl,
        commit,
        systems,
        hostSystems,
      }
    }
    case "serve":
      if (rest.length > 0) {
        throw new Error(usage)
      }
      return { kind: "serve" }
    default:
      throw new Error(usage)
  }
}

export const runRegistryCli = async (
  argv: readonly string[],
  io: RegistryIo = defaultIo,
): Promise<number> => {
  try {
    const command = parseRegistryCommand(argv)
    const config = loadRegistryConfig()

    if (command.kind === "doctor") {
      io.stdout(JSON.stringify({
        ...registryServiceInfo,
        host: config.host,
        port: config.port,
        stateRoot: config.stateRoot,
      }, null, 2))
      return 0
    }

    if (command.kind === "prepare-publication") {
      io.stdout(JSON.stringify(preparePublication(command), null, 2))
      return 0
    }

    const app = createRegistryApp(config).listen({
      hostname: config.host,
      port: config.port,
    })

    io.stdout(`firebreak-registry listening on http://${app.server?.hostname}:${app.server?.port}`)
    return await new Promise<number>(() => {})
  } catch (error) {
    io.stderr(`firebreak-registry: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}
