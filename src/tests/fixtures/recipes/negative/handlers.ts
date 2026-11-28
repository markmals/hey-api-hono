// Handlers that break the contract. Each line marked `expect-error` must fail to compile with
// exactly the listed codes, and no other line may fail: types.test.ts checks both.
import type { Recipe } from "../generated/types.gen.ts";

import { handlers, type AppEnv } from "../app.ts";
import { createRoutes, type RouteHandlers } from "../generated/hono.gen.ts";

declare const recipe: Recipe;

// A required handler is missing.
createRoutes<AppEnv>({ // expect-error TS2741
    listRecipes: handlers.listRecipes,
    createRecipe: handlers.createRecipe,
    getRecipe: handlers.getRecipe,
});

// A handler for an operation the document does not have.
createRoutes<AppEnv>({
    ...handlers,
    archiveRecipe: handlers.getRecipe, // expect-error TS2353
});

export const undeclaredStatus = {
    ...handlers,
    getRecipe: c => c.json(recipe, 201), // expect-error TS2322
} satisfies RouteHandlers<AppEnv>;

export const wrongBodyForStatus = {
    ...handlers,
    getRecipe: c => c.json(recipe, 404), // expect-error TS2322
} satisfies RouteHandlers<AppEnv>;

export const invalidShape = {
    ...handlers,
    listRecipes: c => c.json({ unknown: true }, 200), // expect-error TS2322
} satisfies RouteHandlers<AppEnv>;

export const statusFromContext = {
    ...handlers,
    getRecipe: c => c.json(recipe), // expect-error TS2322
} satisfies RouteHandlers<AppEnv>;

export const rawResponse = {
    ...handlers,
    deleteRecipe: () => new Response(null, { status: 204 }), // expect-error TS2322
} satisfies RouteHandlers<AppEnv>;

export const bodyForEmptyStatus = {
    ...handlers,
    deleteRecipe: c => c.json({}, 204), // expect-error TS2322 TS2769
} satisfies RouteHandlers<AppEnv>;

export const wrongFormat = {
    ...handlers,
    getRecipe: c => c.text("recipe", 200), // expect-error TS2322
} satisfies RouteHandlers<AppEnv>;

export const wrongInputType = {
    ...handlers,
    getRecipe: c => {
        const id: string = c.req.valid("param").id; // expect-error TS2322
        return c.json({ ...recipe, title: id }, 200);
    },
} satisfies RouteHandlers<AppEnv>;

export const undocumentedTarget = {
    ...handlers,
    getRecipe: c => c.json(c.req.valid("json"), 200), // expect-error TS2322 TS2345
} satisfies RouteHandlers<AppEnv>;

export const unknownBinding = {
    ...handlers,
    getRecipe: c => c.json(c.env.DATABASE, 200), // expect-error TS2339
} satisfies RouteHandlers<AppEnv>;
