import { Hono } from "hono";
import { cors } from "hono/cors";
import { beforeEach, describe, expect, it } from "vitest";

import { createApp, handlers, lastSearch, reset } from "./fixtures/catalog/app.ts";
import { createRoutes, uncheckedResponse } from "./fixtures/catalog/generated/hono.gen.ts";

const app = createApp();
const authorized = { "X-Api-Key": "secret" };

function request(path: string, init: RequestInit = {}): Promise<Response> {
    return Promise.resolve(app.request(path, init));
}

function send(
    method: string,
    path: string,
    body: unknown,
    contentType = "application/json",
): Promise<Response> {
    return request(path, {
        method,
        headers: { ...authorized, "Content-Type": contentType },
        body: JSON.stringify(body),
    });
}

beforeEach(reset);

describe("query and header serialization styles", () => {
    it("decodes form, space, pipe and deepObject values to the schema's types", async () => {
        const query =
            "ids=1,2,3&words=red%20lamp&colors=red|blue&price[min]=1.5&price[max]=10&price[currency]=EUR&inStock=true";
        const response = await request(`/items?${query}`, { headers: { "X-Trace": "a, b,c" } });
        expect(response.status).toBe(200);
        expect(lastSearch.query).toEqual({
            ids: [1, 2, 3],
            words: ["red", "lamp"],
            colors: ["red", "blue"],
            price: { min: 1.5, max: 10, currency: "EUR" },
            inStock: true,
        });
        expect(lastSearch.header).toEqual({ "X-Trace": ["a", "b", "c"] });
    });

    it("rejects list items the schema does not accept", async () => {
        expect((await request("/items?ids=1,x")).status).toBe(400);
        expect((await request("/items?colors=red|purple")).status).toBe(400);
    });

    it("accepts only true and false for booleans", async () => {
        expect((await request("/items?inStock=yes")).status).toBe(400);
        expect((await request("/items?inStock=false")).status).toBe(410);
    });

    it("rejects repeated keys for a comma-separated list", async () => {
        const response = await request("/items?ids=1&ids=2");
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ issues: [{ path: ["ids"] }] });
    });

    it("ignores a deepObject __proto__ key instead of polluting prototypes", async () => {
        const response = await request("/items?price[__proto__]=1&price[min]=2");
        expect(response.status).toBe(200);
        expect(lastSearch.query).toEqual({ price: { min: 2 } });
        expect(({} as Record<string, unknown>).min).toBeUndefined();
    });

    it("never reads Object.prototype members as parameters or decoders", async () => {
        const response = await request(
            "/items?price[hasOwnProperty]=x&price[toString]=1&price[min]=2",
        );
        expect(response.status).toBe(200);
        expect(lastSearch.query).toEqual({ price: { min: 2 } });
        expect((await request("/items?constructor=x")).status).toBe(200);
        expect(lastSearch.query).toEqual({ constructor: "x" });
    });
});

describe("route precedence", () => {
    it("matches a concrete path before a templated one", async () => {
        const response = await request("/items/featured");
        expect(response.status).toBe(206);
        expect(await response.json()).toMatchObject({ items: [{ sku: "ABC-0001" }] });
    });
});

describe("security middleware", () => {
    it("runs before validation, so an unauthenticated request never sees validation errors", async () => {
        expect((await request("/items/not-a-sku")).status).toBe(401);
        expect((await request("/items/not-a-sku", { headers: authorized })).status).toBe(400);
    });

    it("leaves operations without security requirements open", async () => {
        expect((await request("/items")).status).toBe(200);
    });
});

describe("request bodies", () => {
    it("passes an absent optional body to the handler as undefined", async () => {
        for (const headers of [authorized, { ...authorized, "Content-Type": "application/json" }]) {
            const response = await request("/items?dryRun=false", { method: "POST", headers });
            expect(response.status).toBe(400);
            expect(response.headers.get("Content-Type")).toBe("application/problem+json");
            expect(await response.json()).toEqual({ title: "An item is required" });
        }
    });

    it("requires a documented +json media type", async () => {
        const patch = { name: "Desk lamp" };
        expect(
            (await send("PATCH", "/items/ABC-0001", patch, "application/merge-patch+json")).status,
        ).toBe(200);
        expect((await send("PATCH", "/items/ABC-0001", patch)).status).toBe(415);
    });
});

describe("responses", () => {
    it("answers a documented redirect", async () => {
        const response = await request("/items/OLD-0001", { headers: authorized });
        expect(response.status).toBe(302);
        expect(response.headers.get("Location")).toBe("/items/ABC-0001");
    });

    it("answers a documented redirect with a body of its documented type", async () => {
        const response = await send("POST", "/items?dryRun=false", {
            sku: "ABC-0001",
            name: "Lamp",
            price: 25,
        });
        expect(response.status).toBe(303);
        expect(response.headers.get("Location")).toBe("/items/ABC-0001");
        expect(await response.json()).toMatchObject({ sku: "ABC-0001", name: "Lamp" });
    });

    it("sends each text response with its documented media type", async () => {
        const plain = await request("/items/ABC-0001/label", { headers: authorized });
        expect([plain.status, plain.headers.get("Content-Type")]).toEqual([
            200,
            "text/plain; charset=UTF-8",
        ]);
        const csv = await request("/items/ABC-0001/label?format=csv", { headers: authorized });
        expect([csv.status, csv.headers.get("Content-Type")]).toEqual([
            203,
            "text/csv; charset=UTF-8",
        ]);
    });

    it("sends a binary body with its documented media type", async () => {
        const response = await request("/items/ABC-0001/image", { headers: authorized });
        expect(response.headers.get("Content-Type")).toBe("image/png");
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(
            new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
        );
    });

    it("sends a schemaless JSON body with its vendor media type", async () => {
        const response = await request("/items/ABC-0001/metadata");
        expect(response.status).toBe(200);
        expect(response.headers.get("Content-Type")).toBe("application/vnd.catalog.metadata+json");
        expect(await response.json()).toEqual({ sku: "ABC-0001", tags: ["lamp"], weight: 1.5 });
    });

    it("sends what the types allow when the handler omits a status", async () => {
        const replaced = await send("PUT", "/items/ABC-0001", {
            sku: "ABC-0001",
            name: "Lamp",
            price: 30,
        });
        expect(replaced.status).toBe(200);
        const reserved = await request("/items/ABC-0001/reservations", {
            method: "POST",
            headers: authorized,
        });
        expect([reserved.status, await reserved.json()]).toEqual([202, { id: "r-ABC-0001" }]);
    });

    it("answers OPTIONS from its own handler", async () => {
        const response = await request("/items/ABC-0001", { method: "OPTIONS" });
        expect([response.status, response.headers.get("Allow")]).toEqual([
            204,
            "GET, PUT, PATCH, OPTIONS",
        ]);
    });

    it("sends an unchecked response untouched, even behind middleware that reads the response", async () => {
        const wrapped = new Hono();
        wrapped.use("*", cors());
        wrapped.route(
            "/",
            createRoutes({
                ...handlers,
                itemLabel: () => uncheckedResponse(new Response("teapot", { status: 418 })),
                postItems: () => uncheckedResponse(new Response(null, { status: 418 })),
            }),
        );
        const label = await wrapped.request("/items/ABC-0001/label", { headers: authorized });
        expect([label.status, await label.text()]).toEqual([418, "teapot"]);
        expect(label.headers.get("Content-Type")).toBe("text/plain;charset=UTF-8");
        const created = await wrapped.request("/items?dryRun=false", {
            method: "POST",
            headers: authorized,
        });
        expect([created.status, created.headers.get("Content-Type")]).toEqual([418, null]);
    });
});

describe("runtime response validation", () => {
    it("lets documented responses through", async () => {
        const response = await send("POST", "/items?dryRun=false", {
            sku: "NEW-0001",
            name: "Desk",
            price: 90,
        });
        expect(response.status).toBe(201);
        expect(response.headers.get("Location")).toBe("/items/NEW-0001");
        expect(
            (await request("/items?dryRun=true", { method: "POST", headers: authorized })).status,
        ).toBe(204);
    });

    it("turns a body that breaks the schema of its status into a 500", async () => {
        const response = await request("/items/BAD-0001", { headers: authorized });
        expect(response.status).toBe(500);
        expect(await response.text()).toBe("Response does not match the API description");
    });

    it("turns a response missing a required header into a 500", async () => {
        const response = await send("POST", "/items?dryRun=false", {
            sku: "NEW-0002",
            name: "no-location",
            price: 1,
        });
        expect(response.status).toBe(500);
    });

    it("turns a documented body that is missing into a 500", async () => {
        const wrapped = new Hono();
        // The handler type forbids this response; the cast exercises the runtime check behind it.
        wrapped.route(
            "/",
            createRoutes({ ...handlers, itemImage: c => c.body(null, 200) as never }),
        );
        const response = await wrapped.request("/items/ABC-0001/image", { headers: authorized });
        expect(response.status).toBe(500);
    });

    it("validates each status against its own schema, not the union of all of them", async () => {
        const response = await request("/items?inStock=false");
        expect(response.status).toBe(410);
        expect(await response.json()).toEqual({ title: "Out of stock items are archived" });
    });

    it("leaves errors thrown by handlers to Hono's error handling", async () => {
        const response = await send(
            "PATCH",
            "/items/XYZ-9999",
            { name: "x" },
            "application/merge-patch+json",
        );
        expect(response.status).toBe(404);
    });
});
