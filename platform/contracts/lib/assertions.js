export const isPlainObject = (value) => (
  value !== null
  && typeof value === "object"
  && !Array.isArray(value)
)

export const expectPlainObject = (value, label) => {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object`)
  }
}

export const expectNonEmptyString = (value, label) => {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} must be a non-empty string`)
  }

  return value.trim()
}

export const expectArray = (value, label) => {
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be an array`)
  }

  return value
}

export const expectStringArray = (value, label) => (
  expectArray(value, label).map((entry, index) => expectNonEmptyString(entry, `${label}[${index}]`))
)

export const expectEnum = (value, label, allowedValues) => {
  const normalizedValue = expectNonEmptyString(value, label)
  if (!allowedValues.includes(normalizedValue)) {
    throw new Error(`${label} must be one of: ${allowedValues.join(", ")}`)
  }

  return normalizedValue
}

export const expectOptionalString = (value, label) => {
  if (value === undefined || value === null || value === "") {
    return null
  }

  return expectNonEmptyString(value, label)
}
