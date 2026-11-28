// RPC client calls the document does not allow. Each marked line must fail to compile.
import { RecipeStore } from "../app.ts";
import { createClient, createRpcApp } from "../client.ts";

const client = createClient(createRpcApp(), { RECIPES: new RecipeStore() });
const soup = { title: "Soup", difficulty: "easy" as const, ingredients: [{ name: "water" }] };

export async function invalidCalls(): Promise<void> {
    await client.api.recipes[":id"].$get({ param: { id: 1 } }); // expect-error TS2322
    await client.api.recipes.$get({ query: { difficulty: "impossible" } }); // expect-error TS2322
    await client.api.recipes.$post({ json: soup }); // expect-error TS2741
    await client.api.recipes.$post({ json: { title: "Soup" }, header: { "Idempotency-Key": "key-0001" } }); // expect-error TS2739
    await client.api.recipes[":id"].$put({ param: { id: "1" } }); // expect-error TS2339

    const found = await client.api.recipes[":id"].$get({ param: { id: "1" } });
    if (found.status === 200) {
        const title: number = (await found.json()).title; // expect-error TS2322
        void title;
    }
}
