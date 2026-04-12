import { Schema } from "effect"

import { parsePackageReference } from "../../../platform/contracts/lib/package-refs.js"

const BuildPlanInputSchema = Schema.Struct({
  releaseReference: Schema.String,
  targetSystem: Schema.String,
  hostSystem: Schema.String,
})

type BuildPlanInput = Schema.Schema.Type<typeof BuildPlanInputSchema>

export type BuildPlan = {
  package: string
  version: string
  release: string
  targetSystem: string
  hostSystem: string
  artifactCache: "attic"
  metadataSource: "registry-release"
}

export const createBuildPlan = (rawInput: BuildPlanInput): BuildPlan => {
  const input = Schema.decodeUnknownSync(BuildPlanInputSchema)(rawInput)
  const parsedReference = parsePackageReference(input.releaseReference)

  if (!parsedReference.package) {
    throw new Error("build planning requires a canonical scope/name package reference")
  }

  if (!parsedReference.version) {
    throw new Error("build planning requires an exact release reference in the form scope/name@version")
  }

  return {
    package: parsedReference.package,
    version: parsedReference.version,
    release: parsedReference.reference,
    targetSystem: input.targetSystem,
    hostSystem: input.hostSystem,
    artifactCache: "attic",
    metadataSource: "registry-release",
  }
}
