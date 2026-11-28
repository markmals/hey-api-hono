// A handwritten recipes API on top of the generated routes, the way an application uses them.
// The project type check compiles it, and runtime.test.ts sends requests to it.
import { Hono } from "hono";

import type { NewRecipe, Recipe } from "./generated/types.gen.ts";

import {
    createRoutes,
    RequestValidationError,
    type RouteHandlers,
    uncheckedResponse,
} from "./generated/hono.gen.ts";

export type AppEnv = {
    Bindings: { RECIPES: RecipeStore };
    Variables: { requestId: string };
};

export class RecipeStore {
    readonly #recipes = new Map<number, Recipe>();
    #nextId = 1;

    add(recipe: NewRecipe): Recipe {
        const created = { ...recipe, id: this.#nextId++ };
        this.#recipes.set(created.id, created);
        return created;
    }

    get(id: number): Recipe | undefined {
        return this.#recipes.get(id);
    }

    delete(id: number): boolean {
        return this.#recipes.delete(id);
    }

    list(): ReadonlyArray<Recipe> {
        return [...this.#recipes.values()];
    }
}

const notFound = (id: number) => ({
    title: "Not Found",
    status: 404,
    detail: `No recipe has id ${id}`,
});

export const handlers = {
    async listRecipes(c) {
        const { limit, offset, tag, difficulty } = c.req.valid("query");
        const matches = c.env.RECIPES.list().filter(
            recipe =>
                (difficulty === undefined || recipe.difficulty === difficulty) &&
                (tag ?? []).every(name =>
                    recipe.ingredients.some(ingredient => ingredient.name === name),
                ),
        );
        return c.json({ items: matches.slice(offset, offset + limit), total: matches.length }, 200);
    },

    async createRecipe(c) {
        if (c.req.valid("header")["Idempotency-Key"] === "conflicting") {
            return c.json({ title: "Duplicate request", status: 422 }, 422);
        }
        return c.json(c.env.RECIPES.add(c.req.valid("json")), 201);
    },

    async getRecipe(c) {
        const { id } = c.req.valid("param");
        const recipe = c.env.RECIPES.get(id);
        return recipe ? c.json(recipe, 200) : c.json(notFound(id), 404);
    },

    deleteRecipe(c) {
        const { id } = c.req.valid("param");
        if (id === 999) {
            return uncheckedResponse(
                new Response("teapot", {
                    status: 418,
                    headers: { "Content-Type": "application/json" },
                }),
            );
        }
        return c.env.RECIPES.delete(id) ? c.body(null, 204) : c.json(notFound(id), 404);
    },
} satisfies RouteHandlers<AppEnv>;

/** The application: generated routes mounted under `/api`, behind ordinary Hono middleware. */
export function createApp(): Hono<AppEnv> {
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
        c.set("requestId", c.req.header("X-Request-Id") ?? "none");
        await next();
        c.header("X-Request-Id", c.get("requestId"));
    });
    app.route("/api", createRoutes<AppEnv>(handlers));
    app.onError((error, c) => {
        if (error instanceof RequestValidationError && error.target === "query") {
            return c.json({ message: "Bad query", issues: error.issues.length }, 400);
        }
        return error instanceof Error &&
            "getResponse" in error &&
            typeof error.getResponse === "function"
            ? (error.getResponse() as Response)
            : c.text("Internal Server Error", 500);
    });
    return app;
}
