const namespacePattern = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u

const expectPlainObject = (value: unknown, label: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be a plain object`)
  }

  return value as Record<string, unknown>
}

const expectNonEmptyString = (value: unknown, label: string): string => {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`)
  }

  return value
}

const validateNamespaceName = (value: unknown, label: string): string => {
  const namespace = expectNonEmptyString(value, label)
  if (!namespacePattern.test(namespace)) {
    throw new Error(`${label} must be a lowercase namespace slug`)
  }

  return namespace
}

const validateNamespaceOwner = (value: unknown, label: string) => {
  const candidate = expectPlainObject(value, label)
  const kind = expectNonEmptyString(candidate.kind, `${label}.kind`)
  if (kind !== "subject" && kind !== "organization") {
    throw new Error(`${label}.kind must be subject or organization`)
  }

  return {
    kind,
    externalId: expectNonEmptyString(candidate.externalId, `${label}.externalId`),
  }
}

export const validateNamespaceRecord = (value: unknown) => {
  const candidate = expectPlainObject(value, "namespaceRecord")

  return {
    namespace: validateNamespaceName(candidate.namespace, "namespaceRecord.namespace"),
    owner: validateNamespaceOwner(candidate.owner, "namespaceRecord.owner"),
    reserved: candidate.reserved === true,
  }
}

export type NamespaceRecord = ReturnType<typeof validateNamespaceRecord>
