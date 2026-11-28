// The configuration a user writes: `npx openapi-ts` loads it and runs the installed plugin.
import { defineConfig } from "@hey-api/openapi-ts";
import { defineConfig as hono } from "@roonieone/hey-api-hono";

export default defineConfig({
    input: "./openapi.yaml",
    output: { path: "./generated", module: { extension: ".ts" } },
    plugins: [
        "@hey-api/typescript",
        "zod",
        hono({ validation: "standard", strictResponses: true }),
    ],
});
