import { runRegistryCli } from "./cli"

const exitCode = await runRegistryCli(Bun.argv.slice(2))

if (exitCode !== 0) {
  process.exit(exitCode)
}
