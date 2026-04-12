import { describe, expect, test } from "bun:test"

import { createBuildPlan } from "../src/build-plan"

describe("createBuildPlan", () => {
  test("builds an Attic-backed plan for an exact release", () => {
    const plan = createBuildPlan({
      releaseReference: "firebreak/example@0.1.0",
      targetSystem: "x86_64-linux",
      hostSystem: "aarch64-darwin",
    })

    expect(plan).toEqual({
      package: "firebreak/example",
      version: "0.1.0",
      release: "firebreak/example@0.1.0",
      targetSystem: "x86_64-linux",
      hostSystem: "aarch64-darwin",
      artifactCache: "attic",
      metadataSource: "registry-release",
    })
  })

  test("fails fast on versionless package references", () => {
    expect(() =>
      createBuildPlan({
        releaseReference: "firebreak/example",
        targetSystem: "x86_64-linux",
        hostSystem: "aarch64-darwin",
      }),
    ).toThrow("build planning requires an exact release reference")
  })
})
