// Checks every tarkov.dev query against tarkov.dev's published schema
// (github.com/the-hideout/tarkov-api, schema-static.mjs), so a typo can't break the app silently.
// Run with: npm test
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { buildSchema, parse, validate } = require("graphql");
const queries = require("../dist/main/queries.js");

const schema = buildSchema(fs.readFileSync(path.join(__dirname, "fixtures/tarkov-schema.graphql"), "utf8"));
for (const [name, q] of Object.entries(queries)) {
  const errors = validate(schema, parse(q));
  assert.deepEqual(errors.map((e) => e.message), [], `${name} is not valid against the schema`);
}
console.log(`queries: ${Object.keys(queries).length} valid against the tarkov.dev schema`);
