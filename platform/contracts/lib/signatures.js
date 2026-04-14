import crypto from "node:crypto"
import fs from "node:fs"

const isJsonOmittedValue = (value) => (
  typeof value === "undefined"
  || typeof value === "function"
  || typeof value === "symbol"
)

const stableStringify = (value) => {
  if (isJsonOmittedValue(value)) {
    return undefined
  }

  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry) ?? "null").join(",")}]`
  }

  if (value !== null && typeof value === "object") {
    const renderedEntries = Object.keys(value)
      .sort()
      .flatMap((key) => {
        const renderedValue = stableStringify(value[key])
        return typeof renderedValue === "undefined" ? [] : [`${JSON.stringify(key)}:${renderedValue}`]
      })
    return `{${renderedEntries.join(",")}}`
  }

  return JSON.stringify(value)
}

export const signRecord = ({
  value,
  privateKeyPath,
}) => {
  const payload = stableStringify(value)
  if (typeof payload === "undefined") {
    throw new TypeError("signature payload must be JSON-serializable")
  }
  const privateKey = fs.readFileSync(privateKeyPath, "utf8")
  const signer = crypto.createSign("SHA256")
  signer.update(payload)
  signer.end()

  return signer.sign(privateKey, "base64")
}

export const verifyRecordSignature = ({
  value,
  publicKeyPath,
  publicKey,
  signature,
}) => {
  const payload = stableStringify(value)
  if (typeof payload === "undefined") {
    throw new TypeError("signature payload must be JSON-serializable")
  }
  const resolvedPublicKey = publicKey ?? fs.readFileSync(publicKeyPath, "utf8")
  const verifier = crypto.createVerify("SHA256")
  verifier.update(payload)
  verifier.end()

  return verifier.verify(resolvedPublicKey, signature, "base64")
}
