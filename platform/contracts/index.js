const packageRefs = require("./lib/package-refs")
const publicationRecords = require("./lib/publication-records")
const buildRecords = require("./lib/build-records")

module.exports = {
  ...packageRefs,
  ...publicationRecords,
  ...buildRecords,
}
