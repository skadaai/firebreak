export class RegistryAuthenticationError extends Error {
  readonly statusCode: number

  constructor(message: string, options?: { statusCode?: number }) {
    super(message)
    this.name = "RegistryAuthenticationError"
    this.statusCode = options?.statusCode ?? 401
  }
}
