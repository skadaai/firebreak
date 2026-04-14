import { parsePackageReference } from "../../../platform/contracts/lib/package-refs.js"
import { canPublishNamespace, type AuthenticatedSubject } from "./auth"
import type { NamespaceRecord } from "./namespace-records"

const packageToNamespace = (packageName: string): string => {
  const [namespace, packageLeaf] = packageName.split("/")
  if (!namespace || !packageLeaf) {
    throw new Error(`package name must include a namespace: ${packageName}`)
  }

  return namespace
}

export const findPublishableNamespaces = ({
  subject,
  namespaceRecords,
}: {
  subject: AuthenticatedSubject
  namespaceRecords: NamespaceRecord[]
}) => namespaceRecords
  .filter((record) => canPublishNamespace({ subject, namespaceRecord: record }))
  .map((record) => record.namespace)

export const requireNamespacePublishAuthorization = ({
  subject,
  packageName,
  namespaceRecord,
}: {
  subject: AuthenticatedSubject
  packageName: string
  namespaceRecord: NamespaceRecord | null
}) => {
  const namespace = packageToNamespace(packageName)
  if (!namespaceRecord) {
    throw new Error(`unknown namespace for package publication: ${namespace}`)
  }

  if (!canPublishNamespace({ subject, namespaceRecord })) {
    throw new Error(`subject ${subject.subjectId} is not allowed to publish into namespace ${namespace}`)
  }
}

export const referenceToPackageName = (reference: string): string => {
  const packageName = parsePackageReference(reference).package
  if (!packageName) {
    throw new Error(`package reference is missing a package name: ${reference}`)
  }

  return packageName
}
