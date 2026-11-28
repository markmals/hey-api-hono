import { coerce, type PluginContext } from "@hey-api/openapi-ts";

import type { HonoPlugin, SchemaPlugin, UserConfig } from "./types.ts";

import { handler } from "./plugin.ts";

const SCHEMA_PLUGINS: ReadonlyArray<SchemaPlugin> = ["valibot", "zod"];

function resolveValidator(value: SchemaPlugin | undefined, context: PluginContext): SchemaPlugin {
    const plugin = value ?? context.resolveTag("validator", { defaultPlugin: "zod" });
    if (!SCHEMA_PLUGINS.includes(plugin as SchemaPlugin)) {
        throw new Error(
            `The hono plugin validates requests with zod or valibot schemas, but the validator plugin is "${String(plugin)}". Set \`validator\` to "zod" or "valibot".`,
        );
    }
    return plugin as SchemaPlugin;
}

/** The plugin definition Hey API registers under the name `hono`. */
export const defaultConfig: HonoPlugin["Config"] = {
    config: {
        includeInEntry: false,
        strictResponses: true,
        validateResponses: false,
        validation: "standard",
        $dependencies: ["validator"],
        validator: coerce((value: SchemaPlugin | undefined, context) =>
            resolveValidator(value, context as PluginContext),
        ),
    },
    dependencies: ["@hey-api/typescript"],
    handler,
    name: "hono",
    symbolMeta: () => ({ artifact: "hono" }),
};

/**
 * The entry {@link defineConfig} returns for the `plugins` array of `openapi-ts.config.ts`.
 * Hey API types that array's `name` as one of its built-in plugin names, so a third-party
 * plugin's entry carries `name: any`, exactly as Hey API's own `definePluginConfig()` returns.
 */
export type HonoPluginEntry = Omit<HonoPlugin["Config"], "name"> & {
    // oxlint-disable-next-line typescript/no-explicit-any -- see the type's documentation.
    readonly name: any;
};

/**
 * Configures the Hono plugin for `openapi-ts.config.ts`.
 *
 * @example
 * ```ts
 * import { defineConfig } from "@hey-api/openapi-ts";
 * import { defineConfig as hono } from "@roonieone/hey-api-hono";
 *
 * export default defineConfig({
 *     input: "./openapi.yaml",
 *     output: "./src/generated",
 *     plugins: ["@hey-api/typescript", "zod", hono()],
 * });
 * ```
 */
export function defineConfig(config: Omit<UserConfig, "name"> = {}): HonoPluginEntry {
    return { ...defaultConfig, config: { ...defaultConfig.config, ...config } };
}
