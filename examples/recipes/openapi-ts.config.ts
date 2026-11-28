import { defineConfig } from "@hey-api/openapi-ts";
import { defineConfig as hono } from "@roonieone/hey-api-hono";

export default defineConfig({
    input: "./openapi.yaml",
    output: "./src/generated",
    plugins: [
        "@hey-api/typescript",
        { name: "zod", requests: true, responses: true },
        hono({ validation: "standard", strictResponses: true }),
    ],
});
