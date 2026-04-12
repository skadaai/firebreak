type NixProgressEvent =
  | {
      action: "msg"
      level?: number
      msg?: string
    }
  | {
      action: "start"
      id: number
      type?: number
      text?: string
      fields?: unknown[]
    }
  | {
      action: "result"
      id: number
      type?: number
      fields?: unknown[]
    }
  | {
      action: "stop"
      id: number
    }

type Activity = {
  type: number | null
  text: string
  lastResultKey: string
}

const NIX_INTERNAL_JSON_PREFIX = "@nix "
const NIX_DOWNLOAD_ACTIVITY_TYPE = 101
const NIX_BUILD_ACTIVITY_TYPE = 105

const stripAnsi = (value: string): string => value.replace(
  // Matches common ANSI escape sequences used by Nix warnings and logs.
  /\u001B\[[0-?]*[ -/]*[@-~]/gu,
  "",
)

const collapseWhitespace = (value: string): string => value.replace(/\s+/gu, " ").trim()

const renderDownloadTarget = (text: string): string => {
  const match = /^downloading '([^']+)'$/u.exec(text)
  if (!match) {
    return text
  }

  return match[1] ?? text
}

const renderBuildTarget = (text: string): string => {
  const match = /^building '([^']+)'$/u.exec(text)
  if (!match) {
    return text
  }

  return match[1] ?? text
}

const maybeRenderInterestingStart = (activity: Activity): string | null => {
  if (!activity.text) {
    return null
  }

  if (activity.type === NIX_DOWNLOAD_ACTIVITY_TYPE) {
    return `nix: downloading ${renderDownloadTarget(activity.text)}`
  }

  if (activity.type === NIX_BUILD_ACTIVITY_TYPE) {
    return `nix: building ${renderBuildTarget(activity.text)}`
  }

  if (activity.text === "querying info about missing paths") {
    return "nix: checking cache availability"
  }

  return `nix: ${activity.text}`
}

const maybeRenderInterestingStop = (activity: Activity): string | null => {
  if (!activity.text) {
    return null
  }

  if (activity.type === NIX_DOWNLOAD_ACTIVITY_TYPE) {
    return `nix: finished downloading ${renderDownloadTarget(activity.text)}`
  }

  if (activity.type === NIX_BUILD_ACTIVITY_TYPE) {
    return `nix: finished building ${renderBuildTarget(activity.text)}`
  }

  return null
}

const maybeRenderResult = (activity: Activity, event: Extract<NixProgressEvent, { action: "result" }>): string | null => {
  const fields = event.fields?.filter((field) => typeof field === "number") as number[] | undefined
  if (!fields || fields.length < 2) {
    return null
  }

  if (activity.type === NIX_DOWNLOAD_ACTIVITY_TYPE) {
    const [done, expected] = fields
    if (typeof done !== "number" || typeof expected !== "number" || expected <= 0) {
      return null
    }

    return `nix: download progress ${done}/${expected} ${renderDownloadTarget(activity.text)}`
  }

  if (activity.type === NIX_BUILD_ACTIVITY_TYPE && fields.length >= 4) {
    const [done, expected, running, failed] = fields
    if (
      typeof done !== "number"
      || typeof expected !== "number"
      || typeof running !== "number"
      || typeof failed !== "number"
      || (done === 0 && expected === 0 && running === 0 && failed === 0)
    ) {
      return null
    }

    return `nix: build progress done=${done} expected=${expected} running=${running} failed=${failed}`
  }

  return null
}

export const createNixProgressReporter = (notify: (message: string) => void) => {
  const activities = new Map<number, Activity>()
  let pending = ""

  const emit = (message: string | null) => {
    if (!message) {
      return
    }

    const rendered = collapseWhitespace(stripAnsi(message))
    if (!rendered) {
      return
    }

    notify(rendered)
  }

  const handleLine = (line: string) => {
    const trimmed = line.trim()
    if (!trimmed) {
      return
    }

    if (!trimmed.startsWith(NIX_INTERNAL_JSON_PREFIX)) {
      emit(trimmed)
      return
    }

    const payload = trimmed.slice(NIX_INTERNAL_JSON_PREFIX.length)

    let event: NixProgressEvent
    try {
      event = JSON.parse(payload) as NixProgressEvent
    } catch {
      emit(trimmed)
      return
    }

    if (event.action === "msg") {
      emit(event.msg ?? "")
      return
    }

    if (event.action === "start") {
      const activity: Activity = {
        type: typeof event.type === "number" ? event.type : null,
        text: typeof event.text === "string" ? event.text : "",
        lastResultKey: "",
      }
      activities.set(event.id, activity)
      emit(maybeRenderInterestingStart(activity))
      return
    }

    if (event.action === "result") {
      const activity = activities.get(event.id)
      if (!activity) {
        return
      }

      const resultKey = JSON.stringify(event.fields ?? [])
      if (resultKey === activity.lastResultKey) {
        return
      }

      activity.lastResultKey = resultKey
      emit(maybeRenderResult(activity, event))
      return
    }

    if (event.action === "stop") {
      const activity = activities.get(event.id)
      if (!activity) {
        return
      }

      activities.delete(event.id)
      emit(maybeRenderInterestingStop(activity))
    }
  }

  return {
    push(chunk: string) {
      pending += chunk

      while (true) {
        const newlineIndex = pending.indexOf("\n")
        if (newlineIndex === -1) {
          return
        }

        handleLine(pending.slice(0, newlineIndex))
        pending = pending.slice(newlineIndex + 1)
      }
    },

    flush() {
      if (!pending) {
        return
      }

      handleLine(pending)
      pending = ""
    },
  }
}
