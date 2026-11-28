import { createClient } from "@hey-api/openapi-ts";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { FIXTURES, fixtureConfig, fixtureOutput } from "./fixtures/fixtures.ts";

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
});
