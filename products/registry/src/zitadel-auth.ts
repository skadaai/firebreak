import type {
  AuthenticatedSubject,
  RegistryAuthProvider,
} from "./auth"
import { RegistryAuthenticationError } from "./auth-errors"

type ZitadelIntrospectionPayload = {
  active?: unknown
  aud?: unknown
  client_id?: unknown
  email?: unknown
  preferred_username?: unknown
  scope?: unknown
  sub?: unknown
  username?: unknown
  [key: string]: unknown
}

export type ZitadelAuthConfig = {
  mode: "zitadel"
  issuer: string
  projectId: string
  introspectionClientId: string
  introspectionClientSecret: string
}

export type ZitadelAuthProviderOptions = {
  fetchImpl?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>
}

const parseBearerToken = (request: Request): string | null => {
  const authorization = request.headers.get("authorization")
  if (!authorization) {
    return null
  }

  const match = /^\s*bearer\s+(?<token>\S+)\s*$/iu.exec(authorization)
  return match?.groups?.token ?? null
}

const requireString = (value: unknown, label: string): string => {
  if (typeof value !== "string" || value.length === 0) {
    throw new RegistryAuthenticationError(`zitadel introspection response is missing ${label}`, {
      statusCode: 503,
    })
  }

  return value
}

const buildIntrospectionUrl = (issuer: string): string => {
  const normalizedIssuer = issuer.endsWith("/") ? issuer.slice(0, -1) : issuer
  return `${normalizedIssuer}/oauth/v2/introspect`
}

const encodeBasicAuth = (clientId: string, clientSecret: string): string => (
  Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64")
)

const toStringArray = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
  }

  if (typeof value === "string" && value.length > 0) {
    return [value]
  }

  return []
}

const extractOrganizationIds = (payload: ZitadelIntrospectionPayload): string[] => {
  const organizationIds = new Set<string>()
  const resourceOwnerId = payload["urn:zitadel:iam:user:resourceowner:id"]
  if (typeof resourceOwnerId === "string" && resourceOwnerId.length > 0) {
    organizationIds.add(resourceOwnerId)
  }

  const resourceOwner = payload["urn:zitadel:iam:user:resourceowner"]
  if (typeof resourceOwner === "string" && resourceOwner.length > 0) {
    organizationIds.add(resourceOwner)
  } else if (resourceOwner && typeof resourceOwner === "object" && "id" in resourceOwner) {
    const id = resourceOwner.id
    if (typeof id === "string" && id.length > 0) {
      organizationIds.add(id)
    }
  }

  return [...organizationIds]
}

const extractRolesFromClaims = (value: unknown): string[] => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return []
  }

  return Object.keys(value).filter((role) => role.length > 0)
}

const extractRolesFromScopes = (scopeClaim: unknown): string[] => {
  if (typeof scopeClaim !== "string" || scopeClaim.length === 0) {
    return []
  }

  return scopeClaim
    .split(/\s+/u)
    .filter((entry) => entry.startsWith("urn:zitadel:iam:org:project:role:"))
    .map((entry) => entry.slice("urn:zitadel:iam:org:project:role:".length))
    .filter((entry) => entry.length > 0)
}

const extractRoles = (payload: ZitadelIntrospectionPayload, projectId: string): string[] => {
  const roles = new Set<string>()

  for (const role of extractRolesFromClaims(payload[`urn:zitadel:iam:org:project:${projectId}:roles`])) {
    roles.add(role)
  }

  for (const role of extractRolesFromClaims(payload["urn:zitadel:iam:org:project:roles"])) {
    roles.add(role)
  }

  for (const role of extractRolesFromScopes(payload.scope)) {
    roles.add(role)
  }

  return [...roles]
}

const hasExpectedAudience = (payload: ZitadelIntrospectionPayload, projectId: string): boolean => {
  const audiences = toStringArray(payload.aud)
  const expectedAudience = `urn:zitadel:iam:org:project:id:${projectId}:aud`
  return audiences.includes(projectId) || audiences.includes(expectedAudience)
}

const inferSubjectType = (payload: ZitadelIntrospectionPayload, subjectId: string): AuthenticatedSubject["subjectType"] => {
  const clientId = typeof payload.client_id === "string" ? payload.client_id : null
  if (clientId && clientId === subjectId) {
    return "service-account"
  }

  return "human"
}

const resolveDisplayName = (payload: ZitadelIntrospectionPayload, subjectId: string): string => {
  for (const candidate of [
    payload.username,
    payload.preferred_username,
    payload.email,
    payload.client_id,
  ]) {
    if (typeof candidate === "string" && candidate.length > 0) {
      return candidate
    }
  }

  return subjectId
}

const mapIntrospectionPayloadToSubject = (
  payload: ZitadelIntrospectionPayload,
  projectId: string,
): AuthenticatedSubject => {
  const subjectId = requireString(payload.sub, "sub")
  if (!hasExpectedAudience(payload, projectId)) {
    throw new RegistryAuthenticationError("zitadel token audience does not include the Firebreak registry project", {
      statusCode: 401,
    })
  }

  return {
    subjectId,
    displayName: resolveDisplayName(payload, subjectId),
    subjectType: inferSubjectType(payload, subjectId),
    organizationIds: extractOrganizationIds(payload),
    roles: extractRoles(payload, projectId),
  }
}

const introspectToken = async ({
  config,
  token,
  fetchImpl,
}: {
  config: ZitadelAuthConfig
  token: string
  fetchImpl: (input: string | URL | Request, init?: RequestInit) => Promise<Response>
}): Promise<AuthenticatedSubject | null> => {
  let response: Response
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5000)
  try {
    response = await fetchImpl(buildIntrospectionUrl(config.issuer), {
      method: "POST",
      headers: {
        authorization: `Basic ${encodeBasicAuth(config.introspectionClientId, config.introspectionClientSecret)}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        token,
      }),
      signal: controller.signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new RegistryAuthenticationError("zitadel introspection request timed out", {
        statusCode: 503,
      })
    }

    throw new RegistryAuthenticationError(
      `zitadel introspection request failed: ${error instanceof Error ? error.message : String(error)}`,
      { statusCode: 503 },
    )
  } finally {
    clearTimeout(timeout)
  }

  if (response.status !== 200) {
    throw new RegistryAuthenticationError(
      `zitadel introspection request failed with status ${response.status}`,
      { statusCode: 503 },
    )
  }

  let payload: ZitadelIntrospectionPayload
  try {
    payload = await response.json() as ZitadelIntrospectionPayload
  } catch (error) {
    throw new RegistryAuthenticationError(
      `zitadel introspection response is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      { statusCode: 503 },
    )
  }

  if (payload.active !== true) {
    return null
  }

  return mapIntrospectionPayloadToSubject(payload, config.projectId)
}

export const createZitadelAuthProvider = (
  config: ZitadelAuthConfig,
  options?: ZitadelAuthProviderOptions,
): RegistryAuthProvider => {
  const fetchImpl = options?.fetchImpl ?? fetch

  return {
    mode: "zitadel",
    authenticateRequest: async (request) => {
      const token = parseBearerToken(request)
      if (!token) {
        return null
      }

      return introspectToken({
        config,
        token,
        fetchImpl,
      })
    },
  }
}
