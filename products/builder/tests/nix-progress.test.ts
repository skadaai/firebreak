import { describe, expect, test } from "bun:test"

import { createNixProgressReporter } from "../src/nix-progress"

describe("createNixProgressReporter", () => {
  test("renders human-readable progress from Nix internal-json events", () => {
    const messages: string[] = []
    const reporter = createNixProgressReporter((message) => {
      messages.push(message)
    })

    reporter.push(`@nix ${JSON.stringify({
      action: "msg",
      level: 0,
      msg: "\u001b[35;1mwarning:\u001b[0m test warning",
    })}\n`)
    reporter.push(`@nix ${JSON.stringify({
      action: "start",
      id: 1,
      type: 0,
      text: "querying info about missing paths",
    })}\n`)
    reporter.push(`@nix ${JSON.stringify({
      action: "start",
      id: 2,
      type: 101,
      text: "downloading 'https://cache.nixos.org/example.narinfo'",
    })}\n`)
    reporter.push(`@nix ${JSON.stringify({
      action: "result",
      id: 2,
      type: 105,
      fields: [3, 10, 0, 0],
    })}\n`)
    reporter.push(`@nix ${JSON.stringify({
      action: "start",
      id: 3,
      type: 105,
      text: "building '/nix/store/example.drv'",
    })}\n`)
    reporter.push(`@nix ${JSON.stringify({
      action: "result",
      id: 3,
      type: 105,
      fields: [0, 1, 1, 0],
    })}\n`)
    reporter.push(`@nix ${JSON.stringify({
      action: "stop",
      id: 2,
    })}\n`)
    reporter.push(`@nix ${JSON.stringify({
      action: "stop",
      id: 3,
    })}\n`)
    reporter.flush()

    expect(messages).toEqual([
      "warning: test warning",
      "nix: checking cache availability",
      "nix: downloading https://cache.nixos.org/example.narinfo",
      "nix: download progress 3/10 https://cache.nixos.org/example.narinfo",
      "nix: building /nix/store/example.drv",
      "nix: build progress done=0 expected=1 running=1 failed=0",
      "nix: finished downloading https://cache.nixos.org/example.narinfo",
      "nix: finished building /nix/store/example.drv",
    ])
  })

  test("deduplicates identical result updates and preserves plain stderr", () => {
    const messages: string[] = []
    const reporter = createNixProgressReporter((message) => {
      messages.push(message)
    })

    reporter.push("plain stderr line\n")
    reporter.push(`@nix ${JSON.stringify({
      action: "start",
      id: 9,
      type: 101,
      text: "downloading 'https://cache.nixos.org/example.narinfo'",
    })}\n`)
    reporter.push(`@nix ${JSON.stringify({
      action: "result",
      id: 9,
      type: 105,
      fields: [1, 3, 0, 0],
    })}\n`)
    reporter.push(`@nix ${JSON.stringify({
      action: "result",
      id: 9,
      type: 105,
      fields: [1, 3, 0, 0],
    })}\n`)
    reporter.flush()

    expect(messages).toEqual([
      "plain stderr line",
      "nix: downloading https://cache.nixos.org/example.narinfo",
      "nix: download progress 1/3 https://cache.nixos.org/example.narinfo",
    ])
  })
})
