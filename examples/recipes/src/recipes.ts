// The handwritten part of the API: one handler per operation, typed by the OpenAPI document.
import type { NewRecipe, Recipe } from "./generated/types.gen";

import { createRoutes } from "./generated/hono.gen";

/** Where recipes live. Each runtime supplies one: Workers KV, or memory under Bun. */
export interface RecipeStore {
    list(limit: number, offset: number): Promise<Array<Recipe>>;
    get(id: number): Promise<Recipe | undefined>;
    add(recipe: NewRecipe): Promise<Recipe>;
}

/** What the routes need from the application around them. */
export type RecipesEnv = { Variables: { recipes: RecipeStore } };

export const recipes = createRoutes<RecipesEnv>({
    async listRecipes(c) {
        const { limit, offset } = c.req.valid("query");
        return c.json(await c.var.recipes.list(limit, offset), 200);
    },

    async getRecipe(c) {
        const { id } = c.req.valid("param");
        const recipe = await c.var.recipes.get(id);
        if (!recipe) {
            return c.json({ title: "Recipe not found", status: 404 }, 404);
        }
        return c.json(recipe, 200);
    },

    async createRecipe(c) {
        return c.json(await c.var.recipes.add(c.req.valid("json")), 201);
    },
});

/** A store that keeps recipes in memory, for Bun and for local runs. */
export function memoryStore(): RecipeStore {
    const all: Array<Recipe> = [];
    return {
        list: async (limit, offset) => all.slice(offset, offset + limit),
        get: async id => all.find(recipe => recipe.id === id),
        add: async recipe => {
            const created = { ...recipe, id: all.length + 1 };
            all.push(created);
            return created;
        },
    };
}
