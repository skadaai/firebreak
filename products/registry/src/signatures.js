import crypto from "node:crypto"
import fs from "node:fs"

const canonicalize = (value) => JSON.stringify(value, Object.keys(value).sort())

export const signRecord = ({
  value,
  privateKeyPath,
}) => {
  const privateKey = fs.readFileSync(privateKeyPath, "utf8")
  const signer = crypto.createSign("SHA256")
  signer.update(canonicalize(value))
  signer.end()

  return signer.sign(privateKey, "base64")
}

export const verifyRecordSignature = ({
  value,
  publicKeyPath,
  signature,
}) => {
  const publicKey = fs.readFileSync(publicKeyPath, "utf8")
  const verifier = crypto.createVerify("SHA256")
  verifier.update(canonicalize(value))
  verifier.end()
  return verifier.verify(publicKey, signature, "base64")
}
