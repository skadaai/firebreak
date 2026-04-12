import crypto from "node:crypto"
import fs from "node:fs"

const stableStringify = (value) => {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(",")}]`
  }

  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`
  }

  return JSON.stringify(value)
}

export const signRecord = ({
  value,
  privateKeyPath,
}) => {
  const privateKey = fs.readFileSync(privateKeyPath, "utf8")
  const signer = crypto.createSign("SHA256")
  signer.update(stableStringify(value))
  signer.end()

  return signer.sign(privateKey, "base64")
}

export const verifyRecordSignature = ({
  value,
  publicKeyPath,
  publicKey,
  signature,
}) => {
  const resolvedPublicKey = publicKey ?? fs.readFileSync(publicKeyPath, "utf8")
  const verifier = crypto.createVerify("SHA256")
  verifier.update(stableStringify(value))
  verifier.end()

  return verifier.verify(resolvedPublicKey, signature, "base64")
}
