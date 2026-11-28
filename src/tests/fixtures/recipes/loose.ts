// With `strictResponses: false`, handlers may return any Response; requests stay validated and typed.
import { createRoutes } from "./generated-loose/hono.gen.ts";

export const loose = createRoutes({
    listRecipes: c => new Response(`limit=${c.req.valid("query").limit}`),
    createRecipe: c => Response.json(c.req.valid("json"), { status: 201 }),
    getRecipe: c => c.json({ id: c.req.valid("param").id }, 200),
    deleteRecipe: c => c.text("gone", 200),
});
