// An application built on the generated routes, run from the packed tarball. `mise run consumer`
// generates ./generated with `npx openapi-ts`, type-checks this file, then runs it under Node with
// code generation from strings disabled, as a strict Content Security Policy would.
import { defineConfig as hono } from "@roonieone/hey-api-hono";
import { Hono } from "hono";
import { hc } from "hono/client";

import { createRoutes } from "./generated/hono.gen.ts";

function expectEqual(actual: unknown, expected: unknown, what: string): void {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(
            `${what}: expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`,
        );
    }
}

const notes = new Map<number, { id: number; text: string }>();

// Mounted with a chained `route()`, so the app's type carries the routes for a Hono RPC client.
const app = new Hono().route(
    "/v1",
    createRoutes({
        listNotes: c => c.json([...notes.values()].slice(0, c.req.valid("query").limit), 200),
        createNote: c => {
            const note = { id: notes.size + 1, text: c.req.valid("json").text };
            notes.set(note.id, note);
            return c.json(note, 201);
        },
        getNote: c => {
            const note = notes.get(c.req.valid("param").id);
            return note ? c.json(note, 200) : c.json({ title: "Not Found" }, 404);
        },
    }),
);

const created = await app.request("/v1/notes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "Buy milk" }),
});
expectEqual(created.status, 201, "POST /v1/notes status");
expectEqual(await created.json(), { id: 1, text: "Buy milk" }, "POST /v1/notes body");

expectEqual((await app.request("/v1/notes/1")).status, 200, "GET /v1/notes/1 status");
const missing = await app.request("/v1/notes/2");
expectEqual(
    [missing.status, missing.headers.get("Content-Type")],
    [404, "application/problem+json"],
    "GET /v1/notes/2",
);
const invalid = await app.request("/v1/notes?limit=0");
expectEqual(invalid.status, 400, "GET /v1/notes?limit=0 status");
expectEqual((await app.request("/v1/notes?limit=1")).status, 200, "GET /v1/notes?limit=1 status");

const client = hc<typeof app>("http://localhost", {
    fetch: (input: string | URL | Request, init?: RequestInit) => app.request(input, init),
});
const fetched = await client.v1.notes[":id"].$get({ param: { id: "1" } });
if (fetched.status !== 200) throw new Error(`RPC GET /v1/notes/:id: status ${fetched.status}`);
const text: string = (await fetched.json()).text;
expectEqual(text, "Buy milk", "RPC GET /v1/notes/:id");

let codeGeneration = "allowed";
try {
    new Function("");
} catch {
    codeGeneration = "blocked";
}
console.log(`The generated routes answered every request with code generation ${codeGeneration}.`);

// Never called: these lines prove the published declarations are precise and deep imports closed.
export async function publishedContract(): Promise<void> {
    // @ts-expect-error validator is "zod" or "valibot".
    hono({ validator: "arktype" });
    // @ts-expect-error strictResponses is a boolean.
    hono({ strictResponses: "yes" });
    // @ts-expect-error dist/ is not exported, so deep imports do not resolve.
    await import("@roonieone/hey-api-hono/dist/index.js");
}
