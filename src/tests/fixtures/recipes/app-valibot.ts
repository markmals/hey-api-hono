// The same handlers served by routes generated with Valibot schemas instead of Zod: the handler
// contract does not depend on the validator.
import { Hono } from "hono";

import { handlers, type AppEnv } from "./app.ts";
import { createRoutes } from "./generated-valibot/hono.gen.ts";

export function createValibotApp(): Hono<AppEnv> {
    return new Hono<AppEnv>().route("/api", createRoutes<AppEnv>(handlers));
}
