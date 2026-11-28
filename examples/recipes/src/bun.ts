// Bun: `bun src/bun.ts` serves the same routes with an in-memory store.
import { Hono } from "hono";
import { logger } from "hono/logger";

import { memoryStore, recipes, type RecipesEnv } from "./recipes";

const store = memoryStore();

const app = new Hono<RecipesEnv>();
app.use("*", logger());
app.use("/api/*", async (c, next) => {
    c.set("recipes", store);
    await next();
});
app.route("/api", recipes);

export default { port: Number(process.env.PORT ?? 3000), fetch: app.fetch };
