// A CommonJS configuration file: the ESM-only build loads through require(esm) in Node 22.12 and later.
const { defineConfig } = require("@roonieone/hey-api-hono");

const entry = defineConfig({ strictResponses: false });
if (entry.name !== "hono" || entry.config.strictResponses !== false) {
    throw new Error(
        `defineConfig: unexpected entry ${JSON.stringify({ name: entry.name, config: entry.config })}`,
    );
}
