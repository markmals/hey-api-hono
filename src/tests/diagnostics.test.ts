import { createClient } from "@hey-api/openapi-ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { defineConfig as hono, type UserConfig } from "../index.ts";

const scratch = await mkdtemp(path.join(tmpdir(), "hey-api-hono-diagnostics-"));
afterAll(() => rm(scratch, { recursive: true, force: true }));

const ok = {
    "200": { description: "OK", content: { "application/json": { schema: { type: "string" } } } },
};

function document(paths: Record<string, unknown>): Record<string, unknown> {
    return { openapi: "3.1.0", info: { title: "Diagnostics", version: "1.0.0" }, paths };
}

/** The message a plugin raised: Hey API wraps it in a `JobError` whose own message is empty. */
function pluginMessage(error: unknown): string {
    const job =
        error instanceof Error && "originalError" in error ? error.originalError : undefined;
    const inner = typeof job === "object" && job !== null && "error" in job ? job.error : error;
    return inner instanceof Error ? inner.message : String(inner);
}

/** Generates `input`; returns the plugin's error message, or `undefined` when generation succeeds. */
async function generate(
    input: Record<string, unknown>,
    options: Omit<UserConfig, "name"> = {},
): Promise<string | undefined> {
    return createClient({
        input,
        output: await mkdtemp(path.join(scratch, "out-")),
        logs: { level: "silent", file: false },
        plugins: ["@hey-api/typescript", "zod", hono(options)],
    }).then(() => undefined, pluginMessage);
}

describe("generation stops with a diagnostic", () => {
    it.each([
        [
            "a cookie parameter",
            {
                "/a": {
                    get: {
                        parameters: [{ name: "session", in: "cookie", schema: { type: "string" } }],
                        responses: ok,
                    },
                },
            },
            'GET /a: cookie parameter "session": cookie parameters are not supported',
        ],
        [
            "a matrix path parameter",
            {
                "/a/{id}": {
                    get: {
                        parameters: [
                            {
                                name: "id",
                                in: "path",
                                required: true,
                                style: "matrix",
                                schema: { type: "string" },
                            },
                        ],
                        responses: ok,
                    },
                },
            },
            'GET /a/{id}: path parameter "id": style "matrix" is not supported',
        ],
        [
            "an exploded form object in the query",
            {
                "/a": {
                    get: {
                        parameters: [
                            {
                                name: "filter",
                                in: "query",
                                schema: {
                                    type: "object",
                                    properties: { min: { type: "integer" } },
                                },
                            },
                        ],
                        responses: ok,
                    },
                },
            },
            'GET /a: query parameter "filter": object values are only supported with style "deepObject"',
        ],
        [
            "a query parameter described by content",
            {
                "/a": {
                    get: {
                        parameters: [
                            {
                                name: "filter",
                                in: "query",
                                content: { "application/json": { schema: { type: "object" } } },
                            },
                        ],
                        responses: ok,
                    },
                },
            },
            'GET /a: query parameter "filter": parameters described by "content" are not supported',
        ],
        [
            "a multipart request body",
            {
                "/a": {
                    post: {
                        requestBody: {
                            content: {
                                "multipart/form-data": {
                                    schema: {
                                        type: "object",
                                        properties: { file: { type: "string" } },
                                    },
                                },
                            },
                        },
                        responses: ok,
                    },
                },
            },
            "POST /a: request body: media type multipart/form-data is not supported; only JSON bodies are",
        ],
        [
            "a body that also accepts a form",
            {
                "/a": {
                    post: {
                        requestBody: {
                            content: {
                                "application/json": { schema: { type: "object" } },
                                "application/x-www-form-urlencoded": { schema: { type: "object" } },
                            },
                        },
                        responses: ok,
                    },
                },
            },
            "POST /a: request body: media type application/x-www-form-urlencoded is not supported; only JSON bodies are",
        ],
        [
            "JSON media types with different schemas",
            {
                "/a": {
                    patch: {
                        requestBody: {
                            content: {
                                "application/json": { schema: { type: "object" } },
                                "application/merge-patch+json": { schema: { type: "array" } },
                            },
                        },
                        responses: ok,
                    },
                },
            },
            "PATCH /a: request body: the media types application/json, application/merge-patch+json have different schemas",
        ],
        [
            "a HEAD operation",
            {
                "/a": {
                    get: { responses: ok },
                    head: { responses: { "200": { description: "OK" } } },
                },
            },
            "HEAD /a: Hono answers HEAD requests with the GET route of the same path",
        ],
        [
            "a TRACE operation",
            { "/a": { trace: { responses: ok } } },
            "TRACE /a: the Fetch standard forbids TRACE requests",
        ],
        [
            "a path template Hono cannot match",
            { "/files/{name}.{extension}": { get: { responses: ok } } },
            'GET /files/{name}.{extension}: path segment "{name}.{extension}" mixes a template with other text',
        ],
        [
            "two templates that match the same requests",
            { "/a/{x}": { get: { responses: ok } }, "/a/{y}": { get: { responses: ok } } },
            "GET /a/{y}: matches the same requests as /a/{x}",
        ],
        [
            "an informational response",
            { "/a": { get: { responses: { "103": { description: "Early hints" }, ...ok } } } },
            "GET /a: response 103: Hono cannot send informational (1XX) responses",
        ],
        [
            "a body on a status that cannot have one",
            {
                "/a": {
                    get: {
                        responses: {
                            "204": {
                                description: "x",
                                content: { "application/json": { schema: {} } },
                            },
                        },
                    },
                },
            },
            "GET /a: response 204: HTTP does not allow a body with this status",
        ],
        [
            "a redirect with an inline JSON schema",
            {
                "/a": {
                    get: {
                        responses: {
                            ...ok,
                            "303": {
                                description: "See other",
                                content: { "application/json": { schema: { type: "object" } } },
                            },
                        },
                    },
                },
            },
            "GET /a: response 303: @hey-api/typescript generates no type for this body",
        ],
    ])("for %s", async (_, paths, message) => {
        expect(await generate(document(paths))).toContain(message);
    });

    it("not for a content parameter an operation overrides with a schema", async () => {
        const contentId = {
            name: "id",
            in: "path",
            required: true,
            content: { "application/json": { schema: { type: "string" } } },
        };
        const schemaId = { name: "id", in: "path", required: true, schema: { type: "string" } };
        const paths = {
            "/a/{id}": { parameters: [contentId], get: { parameters: [schemaId], responses: ok } },
        };
        expect(await generate(document(paths))).toBeUndefined();
    });

    it("lists every problem at once", async () => {
        const paths = {
            "/a": {
                get: {
                    parameters: [{ name: "s", in: "cookie", schema: { type: "string" } }],
                    responses: ok,
                },
            },
            "/b": { trace: { responses: ok } },
        };
        expect(await generate(document(paths))).toMatch(/cookie parameter "s"[\s\S]*TRACE \/b/);
    });

    it("for an inline response schema that runtime validation would need from components", async () => {
        const inline = { content: { "application/json": { schema: { type: "object" } } } };
        const paths = {
            "/a": {
                get: {
                    responses: {
                        "200": { description: "OK", ...inline },
                        "404": { description: "No", ...inline },
                    },
                },
            },
        };
        expect(await generate(document(paths), { validateResponses: true })).toContain(
            "GET /a: response 404: validateResponses needs its JSON schema in components/schemas",
        );
        expect(await generate(document(paths))).toBeUndefined();
    });

    it("for request schemas the validator plugin did not generate", async () => {
        const paths = {
            "/a": {
                get: {
                    parameters: [{ name: "q", in: "query", schema: { type: "string" } }],
                    responses: ok,
                },
            },
        };
        const error = await createClient({
            input: document(paths),
            output: await mkdtemp(path.join(scratch, "out-")),
            logs: { level: "silent", file: false },
            plugins: ["@hey-api/typescript", { name: "zod", requests: false }, hono()],
        }).then(() => undefined, pluginMessage);
        expect(error).toContain(
            "GET /a: the zod plugin generated no schema for the query parameters",
        );
    });

    it("for a Swagger 2.0 document", async () => {
        const swagger = {
            swagger: "2.0",
            info: { title: "Old", version: "1" },
            paths: { "/a": { get: { responses: { "200": { description: "OK" } } } } },
        };
        expect(await generate(swagger)).toContain("convert this Swagger 2.0 document first");
    });
});
