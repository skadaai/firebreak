import type { NamespaceRecord } from "./namespace-records"

export type AuthenticatedSubject = {
  subjectId: string
  displayName: string
  subjectType: "human" | "service-account"
  organizationIds: string[]
  roles: string[]
}

export type RegistryAuthConfig =
  | {
      mode: "none"
    }
  | {
      mode: "dev-static-token"
      tokens: Array<{
        token: string
        subject: AuthenticatedSubject
      }>
    }

export type RegistryAuthProvider = {
  mode: RegistryAuthConfig["mode"]
  authenticateRequest: (request: Request) => AuthenticatedSubject | null
}

const parseBearerToken = (request: Request): string | null => {
  const authorization = request.headers.get("authorization")
  if (!authorization) {
    return null
  }

  const match = /^Bearer (?<token>.+)$/u.exec(authorization)
  return match?.groups?.token ?? null
}

export const createRegistryAuthProvider = (config: RegistryAuthConfig): RegistryAuthProvider => {
  if (config.mode === "none") {
    return {
      mode: "none",
      authenticateRequest: () => null,
    }
  }

  const subjectsByToken = new Map(config.tokens.map((entry) => [entry.token, entry.subject]))

  return {
    mode: config.mode,
    authenticateRequest: (request) => {
      const token = parseBearerToken(request)
      if (!token) {
        return null
      }

      return subjectsByToken.get(token) ?? null
    },
  }
}

export const requireAuthenticatedSubject = (provider: RegistryAuthProvider, request: Request): AuthenticatedSubject => {
  const subject = provider.authenticateRequest(request)
  if (!subject) {
    throw new Error("registry authentication required")
  }

  return subject
}

export const subjectHasRole = (subject: AuthenticatedSubject, role: string): boolean => (
  subject.roles.includes(role)
)

export const requireSubjectRole = (subject: AuthenticatedSubject, role: string): AuthenticatedSubject => {
  if (!subjectHasRole(subject, role)) {
    throw new Error(`subject ${subject.subjectId} is missing required role ${role}`)
  }

  return subject
}

export const canPublishNamespace = ({
  subject,
  namespaceRecord,
}: {
  subject: AuthenticatedSubject
  namespaceRecord: NamespaceRecord
}): boolean => {
  if (namespaceRecord.owner.kind === "subject") {
    return subject.subjectId === namespaceRecord.owner.externalId
  }

  return subject.organizationIds.includes(namespaceRecord.owner.externalId)
}
