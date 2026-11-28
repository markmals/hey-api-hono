// Cloudflare Workers: recipes live in a KV namespace bound as RECIPES (see wrangler.jsonc).
import { Hono } from "hono";
import { logger } from "hono/logger";

import type { NewRecipe, Recipe } from "./generated/types.gen";

import { recipes, type RecipeStore, type RecipesEnv } from "./recipes";

type Env = { Bindings: { RECIPES: KVNamespace } } & RecipesEnv;

function kvStore(kv: KVNamespace): RecipeStore {
    const read = async () => (await kv.get<Array<Recipe>>("recipes", "json")) ?? [];
    return {
        list: async (limit, offset) => (await read()).slice(offset, offset + limit),
        get: async id => (await read()).find(recipe => recipe.id === id),
        add: async (recipe: NewRecipe) => {
            const all = await read();
            const created = { ...recipe, id: all.length + 1 };
            await kv.put("recipes", JSON.stringify([...all, created]));
            return created;
        },
    };
}

const app = new Hono<Env>();
app.use("*", logger());
app.use("/api/*", async (c, next) => {
    c.set("recipes", kvStore(c.env.RECIPES));
    await next();
});
app.route("/api", recipes);

export default app;
