import { runBuilderCli } from "./cli"

const exitCode = await runBuilderCli(Bun.argv.slice(2))

if (exitCode !== 0) {
  process.exit(exitCode)
}
