const isPlainObject = (value) => (
  value !== null
  && typeof value === "object"
  && !Array.isArray(value)
)

const expectPlainObject = (value, label) => {
  if (!isPlainObject(value)) {
    throw new Error(`${label} must be an object`)
  }
}

const expectNonEmptyString = (value, label) => {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} must be a non-empty string`)
  }

  return value.trim()
}

const expectArray = (value, label) => {
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be an array`)
  }

  return value
}

const expectStringArray = (value, label) => (
  expectArray(value, label).map((entry, index) => expectNonEmptyString(entry, `${label}[${index}]`))
)

const expectEnum = (value, label, allowedValues) => {
  const normalizedValue = expectNonEmptyString(value, label)
  if (!allowedValues.includes(normalizedValue)) {
    throw new Error(`${label} must be one of: ${allowedValues.join(", ")}`)
  }

  return normalizedValue
}

const expectOptionalString = (value, label) => {
  if (value === undefined || value === null || value === "") {
    return null
  }

  return expectNonEmptyString(value, label)
}

module.exports = {
  expectArray,
  expectEnum,
  expectNonEmptyString,
  expectOptionalString,
  expectPlainObject,
  expectStringArray,
  isPlainObject,
}
