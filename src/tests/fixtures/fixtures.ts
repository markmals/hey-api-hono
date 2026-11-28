import type { UserConfig } from "@hey-api/openapi-ts";

import path from "node:path";

import { defineConfig as hono, type UserConfig as HonoOptions } from "../../index.ts";

/** An API description and the plugin options its committed output was generated with. */
export interface Fixture {
    /** The directory under `src/tests/fixtures/` that holds `openapi.yaml`. */
    readonly document: string;
    /** The output directory under the document's directory. */
    readonly output: string;
    readonly validator: "valibot" | "zod";
    readonly options?: Omit<HonoOptions, "name" | "validator">;
}

export const FIXTURES_DIRECTORY: string = import.meta.dirname;

export const FIXTURES: ReadonlyArray<Fixture> = [
    { document: "recipes", output: "generated", validator: "zod" },
    { document: "recipes", output: "generated-valibot", validator: "valibot" },
    {
        document: "recipes",
        output: "generated-loose",
        validator: "zod",
        options: { strictResponses: false },
    },
    {
        document: "catalog",
        output: "generated",
        validator: "zod",
        options: { validateResponses: true },
    },
];

/** The Hey API configuration that writes `fixture` to `outputPath`. */
export function fixtureConfig(fixture: Fixture, outputPath: string): UserConfig {
    return {
        input: path.join(FIXTURES_DIRECTORY, fixture.document, "openapi.yaml"),
        output: outputPath,
        logs: { level: "silent", file: false },
        plugins: [
            "@hey-api/typescript",
            fixture.validator,
            hono({ ...fixture.options, validator: fixture.validator }),
        ],
    };
}

/** Where the committed output of `fixture` lives. */
export function fixtureOutput(fixture: Fixture): string {
    return path.join(FIXTURES_DIRECTORY, fixture.document, fixture.output);
}
