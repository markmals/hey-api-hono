import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { compileErrors } from "./compile.ts";

const FIXTURES = path.join(import.meta.dirname, "fixtures");
const MARKER = /\/\/ expect-error((?: TS\d+)+)\s*$/;

/** `file:line TS1234` for each error a `// expect-error TS1234` marker expects, sorted. */
async function markers(directory: string): Promise<ReadonlyArray<string>> {
    const expected: Array<string> = [];
    for (const file of await readdir(directory)) {
        if (!file.endsWith(".ts")) continue;
        const lines = (await readFile(path.join(directory, file), "utf8")).split("\n");
        lines.forEach((line, index) => {
            for (const code of MARKER.exec(line)?.[1]?.trim().split(" ") ?? []) {
                expected.push(`${file}:${index + 1} ${code}`);
            }
        });
    }
    return expected.sort();
}

describe("handlers that break the contract", async () => {
    const fixtures = (await readdir(FIXTURES, { withFileTypes: true })).filter(entry =>
        entry.isDirectory(),
    );
    for (const fixture of fixtures) {
        const negative = path.join(FIXTURES, fixture.name, "negative");
        const files = await readdir(negative).catch(() => []);
        if (files.length === 0) continue;

        it(`fail to compile exactly where ${fixture.name}/negative expects`, async () => {
            const expected = await markers(negative);
            expect(expected.length).toBeGreaterThan(0);
            expect(await compileErrors(path.join(negative, "tsconfig.json"))).toEqual(expected);
        }, 30_000);
    }
});
