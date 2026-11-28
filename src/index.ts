/**
 * A Hey API plugin that generates strictly typed Hono sub-applications from OpenAPI documents.
 * Everything exported here is part of the published contract; anything else in `src/` is
 * internal and may change in any release.
 *
 * @packageDocumentation
 */

export { defaultConfig, defineConfig } from "./config.ts";
export type { Config, HonoPlugin, SchemaPlugin, UserConfig } from "./types.ts";
