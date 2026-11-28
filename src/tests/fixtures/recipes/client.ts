// A typed Hono RPC client for the recipes app, as an application would build one: the routes
// are mounted with a chained `route()`, so the app's type carries their schema.
import { Hono } from "hono";
import { hc } from "hono/client";

import { handlers, type AppEnv } from "./app.ts";
import { createRoutes } from "./generated/hono.gen.ts";

export function createRpcApp() {
    return new Hono<AppEnv>().route("/api", createRoutes<AppEnv>(handlers));
}

export type RpcApp = ReturnType<typeof createRpcApp>;

/** A client that sends its requests straight to `app`, with `bindings` as the environment. */
export function createClient(app: RpcApp, bindings: AppEnv["Bindings"]) {
    return hc<RpcApp>("http://localhost", {
        fetch: (input: string | URL | Request, init?: RequestInit) =>
            app.request(input, init, bindings),
    });
}
