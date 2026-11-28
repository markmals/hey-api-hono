import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../..");
const TSRS = path.join(ROOT, "node_modules/.bin/tsrs");
const FIXTURES = path.join(import.meta.dirname, "fixtures");

/** `file:line TS1234` for each error the compiler reports or a marker expects. */
type Expectation = string;

const MARKER = /\/\/ expect-error((?: TS\d+)+)\s*$/;
const DIAGNOSTIC = /^(.+?)\((\d+),\d+\): error (TS\d+):/;

async function markers(directory: string): Promise<ReadonlyArray<Expectation>> {
    const expected: Array<Expectation> = [];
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

/** Compiles a project and returns its errors; the compiler's own exit code says only "some". */
async function errors(project: string): Promise<ReadonlyArray<Expectation>> {
    const output = await promisify(execFile)(TSRS, [
        "--project",
        project,
        "--pretty",
        "false",
    ]).then(
        result => result.stdout,
        (failure: { stdout?: string }) => failure.stdout ?? "",
    );
    return output
        .split("\n")
        .flatMap(line => {
            const match = DIAGNOSTIC.exec(line);
            return match ? [`${path.basename(match[1]!)}:${match[2]} ${match[3]}`] : [];
        })
        .sort();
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
            expect(await errors(path.join(negative, "tsconfig.json"))).toEqual(expected);
        }, 30_000);
    }
});
