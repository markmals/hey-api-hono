import type { DefinePlugin, Plugin } from "@hey-api/openapi-ts";

/** The Hey API plugins whose request schemas this plugin can validate with. */
export type SchemaPlugin = "valibot" | "zod";

/** Options for {@link defineConfig}, as written in `openapi-ts.config.ts`. */
export type UserConfig = { name: "hono" } & Plugin.Hooks &
    Plugin.UserExports & {
        /**
         * How requests are validated at runtime. `"standard"` validates every documented
         * parameter and body with `@hono/standard-validator`, using the schemas the
         * {@link UserConfig.validator | validator} plugin generates.
         *
         * @default "standard"
         */
        validation?: "standard";
        /**
         * The Hey API plugin that generates the request schemas. Defaults to the validator
         * plugin in your `plugins` list, or `zod` when there is none.
         */
        validator?: SchemaPlugin;
        /**
         * Restrict each handler's return type to the responses its operation documents:
         * the status code, the body type and the response format must all match. When
         * `false`, a handler may return any `Response`.
         *
         * @default true
         */
        strictResponses?: boolean;
        /**
         * Check every response at runtime against the operation's documented responses:
         * the status code, the media type, required headers and, for JSON, the body.
         * A response that does not match becomes a 500 error.
         *
         * @default false
         */
        validateResponses?: boolean;
    };

/** The resolved configuration a plugin instance reads. */
export type Config = { name: "hono" } & Plugin.Hooks &
    Plugin.Exports & {
        validation: "standard";
        validator: SchemaPlugin;
        strictResponses: boolean;
        validateResponses: boolean;
    };

/** The Hey API type bundle for this plugin. */
export type HonoPlugin = DefinePlugin<UserConfig, Config>;
