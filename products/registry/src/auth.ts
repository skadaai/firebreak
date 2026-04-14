import type { NamespaceRecord } from "./namespace-records"
import { RegistryAuthenticationError } from "./auth-errors"
import { createZitadelAuthProvider, type ZitadelAuthProviderOptions } from "./zitadel-auth"
export { RegistryAuthenticationError } from "./auth-errors"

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
  | {
      mode: "zitadel"
      issuer: string
      projectId: string
      cliClientId: string
      introspectionClientId: string
      introspectionClientSecret: string
    }

export type RegistryAuthProvider = {
  mode: RegistryAuthConfig["mode"]
  authenticateRequest: (request: Request) => Promise<AuthenticatedSubject | null>
}

export const describeRegistryAuth = (config: RegistryAuthConfig) => {
  if (config.mode !== "zitadel") {
    return {
      mode: config.mode,
      login: null,
    }
  }

  return {
    mode: config.mode,
    login: {
      provider: "zitadel" as const,
      issuer: config.issuer,
      clientId: config.cliClientId,
      deviceAuthorizationEndpoint: `${config.issuer.replace(/\/$/u, "")}/oauth/v2/device_authorization`,
      tokenEndpoint: `${config.issuer.replace(/\/$/u, "")}/oauth/v2/token`,
      scopes: [
        "openid",
        "profile",
        "email",
        `urn:zitadel:iam:org:project:id:${config.projectId}:aud`,
        `urn:zitadel:iam:org:project:id:${config.projectId}:roles`,
      ],
    },
  }
}

const parseBearerToken = (request: Request): string | null => {
  const authorization = request.headers.get("authorization")
  if (!authorization) {
    return null
  }

  const match = /^\s*bearer\s+(?<token>\S+)\s*$/iu.exec(authorization)
  return match?.groups?.token ?? null
}

export const createRegistryAuthProvider = (
  config: RegistryAuthConfig,
  options?: ZitadelAuthProviderOptions,
): RegistryAuthProvider => {
  if (config.mode === "none") {
    return {
      mode: "none",
      authenticateRequest: async () => null,
    }
  }

  if (config.mode === "zitadel") {
    return createZitadelAuthProvider(config, options)
  }

  const subjectsByToken = new Map(config.tokens.map((entry) => [entry.token, entry.subject]))

  return {
    mode: config.mode,
    authenticateRequest: async (request) => {
      const token = parseBearerToken(request)
      if (!token) {
        return null
      }

      return subjectsByToken.get(token) ?? null
    },
  }
}

export const requireAuthenticatedSubject = async (
  provider: RegistryAuthProvider,
  request: Request,
): Promise<AuthenticatedSubject> => {
  const subject = await provider.authenticateRequest(request)
  if (!subject) {
    throw new RegistryAuthenticationError("registry authentication required")
  }

  return subject
}

export const subjectHasRole = (subject: AuthenticatedSubject, role: string): boolean => (
  subject.roles.includes(role)
)

export const requireSubjectRole = (subject: AuthenticatedSubject, role: string): AuthenticatedSubject => {
  if (!subjectHasRole(subject, role)) {
    throw new RegistryAuthenticationError(`subject ${subject.subjectId} is missing required role ${role}`, {
      statusCode: 403,
    })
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
