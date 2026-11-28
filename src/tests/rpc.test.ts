import { Hono } from "hono";
import { hc } from "hono/client";
import { describe, expect, expectTypeOf, it } from "vitest";

import type { Difficulty } from "./fixtures/recipes/generated/types.gen.ts";

import { handlers as catalogHandlers, lastSearch, reset } from "./fixtures/catalog/app.ts";
import { createRoutes as catalogRoutes } from "./fixtures/catalog/generated/hono.gen.ts";
import { RecipeStore } from "./fixtures/recipes/app.ts";
import { createClient, createRpcApp } from "./fixtures/recipes/client.ts";

const soup = {
    title: "Soup",
    difficulty: "easy" as const,
    ingredients: [{ name: "water" }, { name: "salt" }],
};

describe("a Hono RPC client of the mounted routes", () => {
    const client = createClient(createRpcApp(), { RECIPES: new RecipeStore() });

    it("sends typed requests and reads each documented response with its own body type", async () => {
        const created = await client.api.recipes.$post({
            json: soup,
            header: { "Idempotency-Key": "key-0001" },
        });
        expect(created.status).toBe(201);
        if (created.status !== 201) return;
        const recipe = await created.json();
        expectTypeOf(recipe.id).toEqualTypeOf<number>();
        expectTypeOf(recipe.difficulty).toEqualTypeOf<Difficulty>();

        const found = await client.api.recipes[":id"].$get({ param: { id: String(recipe.id) } });
        expect(found.status).toBe(200);
        if (found.status === 404) {
            expectTypeOf((await found.json()).title).toEqualTypeOf<string>();
            return;
        }
        expectTypeOf(found.status).toEqualTypeOf<200>();
        expect(await found.json()).toMatchObject({ title: "Soup" });

        const listed = await client.api.recipes.$get({
            query: { limit: "5", tag: ["water", "salt"], difficulty: "easy" },
        });
        const page = await listed.json();
        expectTypeOf(page.total).toEqualTypeOf<number>();
        expect(page).toMatchObject({ total: 1 });
    });

    it("types a response without a body as having none", async () => {
        const deleted = await client.api.recipes[":id"].$delete({ param: { id: "1" } });
        expect(deleted.status).toBe(204);
        expectTypeOf(deleted.status).toEqualTypeOf<204 | 404>();
    });
});

describe("a Hono RPC client of a document with serialization styles", () => {
    const app = new Hono().route("/", catalogRoutes(catalogHandlers));
    const client = hc<typeof app>("http://localhost", {
        fetch: (input: string | URL | Request, init?: RequestInit) => app.request(input, init),
    });

    it("sends delimited lists as one value and deepObject properties as bracketed keys", async () => {
        reset();
        const response = await client.items.$get({
            // A parameter named like an Object.prototype member must be spelled out: TypeScript
            // reads a missing `constructor` from an object literal as Object's own.
            query: { ids: "1,2", colors: "red|blue", "price[min]": "1.5", constructor: undefined },
        });
        expect(response.status).toBe(200);
        expect(lastSearch.query).toEqual({
            ids: [1, 2],
            colors: ["red", "blue"],
            price: { min: 1.5 },
        });
    });
});
