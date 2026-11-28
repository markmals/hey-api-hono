import { createClient } from "@hey-api/openapi-ts";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { defineConfig as hono } from "../index.ts";
import { compileErrors, ROOT } from "./compile.ts";
import { FIXTURES, FIXTURES_DIRECTORY, fixtureConfig, fixtureOutput } from "./fixtures/fixtures.ts";

const scratch = await mkdtemp(path.join(tmpdir(), "hey-api-hono-"));
afterAll(() => rm(scratch, { recursive: true, force: true }));

async function generate(
    fixture: (typeof FIXTURES)[number],
    name: string,
): Promise<Map<string, string>> {
    const output = path.join(scratch, name);
    await createClient(fixtureConfig(fixture, output));
    return read(output);
}

async function read(directory: string): Promise<Map<string, string>> {
    const files = new Map<string, string>();
    for (const file of (await readdir(directory)).sort()) {
        files.set(file, await readFile(path.join(directory, file), "utf8"));
    }
    return files;
}

describe("the Hey API pipeline with the hono plugin", () => {
    FIXTURES.forEach((fixture, index) => {
        const label = `${fixture.document}/${fixture.output}`;

        it(`generates the committed ${label} (run \`mise run fixtures\` after an intended change)`, async () => {
            const generated = await generate(fixture, `golden-${index}`);
            expect(generated).toEqual(await read(fixtureOutput(fixture)));
        });

        it(`generates ${label} identically twice`, async () => {
            const first = await generate(fixture, `first-${index}`);
            expect(await generate(fixture, `second-${index}`)).toEqual(first);
        });
    });

    it("finds the schemas and types Hey API generated under custom names", async () => {
        // Inside the checkout, so the compiler resolves hono and zod from its node_modules.
        const output = path.join(ROOT, "node_modules/.cache/hey-api-hono-tests/custom-naming");
        await rm(output, { recursive: true, force: true });
        await createClient({
            input: path.join(FIXTURES_DIRECTORY, "recipes/openapi.yaml"),
            output,
            logs: { level: "silent", file: false },
            plugins: [
                {
                    name: "@hey-api/typescript",
                    responses: { name: "{{name}}Replies" },
                    errors: { name: "{{name}}Failures" },
                },
                {
                    name: "zod",
                    definitions: { name: "{{name}}Schema" },
                    requests: {
                        body: { name: "{{name}}Payload" },
                        headers: { name: "{{name}}HeaderParams" },
                        path: { name: "{{name}}PathParams" },
                        query: { name: "{{name}}QueryParams" },
                    },
                },
                hono(),
            ],
        });
        const code = await readFile(path.join(output, "hono.gen.ts"), "utf8");
        for (const name of [
            "listRecipesQueryParams",
            "createRecipePayload",
            "createRecipeHeaderParams",
            "getRecipePathParams",
            "GetRecipeReplies",
            "GetRecipeFailures",
        ]) {
            expect(code).toContain(name);
        }
        expect(code).not.toMatch(/\bz[A-Z]\w*(Query|Body|Path|Headers)\b/);

        await mkdir(output, { recursive: true });
        const tsconfig = {
            extends: path.join(ROOT, "src/tests/tsconfig.json"),
            include: ["*.ts"],
            exclude: [],
        };
        await writeFile(path.join(output, "tsconfig.json"), JSON.stringify(tsconfig));
        expect(await compileErrors(path.join(output, "tsconfig.json"))).toEqual([]);
    });

    it("keys handlers by Hey API's operation ids, which stay unique when the document repeats one", async () => {
        const ok = {
            "200": {
                description: "OK",
                content: { "application/json": { schema: { type: "string" } } },
            },
        };
        const output = path.join(scratch, "operation-ids");
        await createClient({
            input: {
                openapi: "3.1.0",
                info: { title: "Ids", version: "1" },
                paths: {
                    "/a": { get: { operationId: "fetchThing", responses: ok } },
                    "/b": { get: { operationId: "fetchThing", responses: ok } },
                    "/c/{id}": {
                        delete: {
                            parameters: [
                                {
                                    name: "id",
                                    in: "path",
                                    required: true,
                                    schema: { type: "string" },
                                },
                            ],
                            responses: ok,
                        },
                    },
                },
            },
            output,
            logs: { level: "silent", file: false },
            plugins: ["@hey-api/typescript", "zod", hono()],
        });
        const code = await readFile(path.join(output, "hono.gen.ts"), "utf8");
        const handlers = /export type RouteHandlers<[^>]*> = \{([^}]*)\}/.exec(code)?.[1] ?? "";
        expect(handlers.match(/^\s+(\w+):/gm)?.map(key => key.trim())).toEqual([
            "deleteCById:",
            "fetchThing:",
            "fetchThing2:",
        ]);
    });
});
