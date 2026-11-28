// A catalog API that exercises parameter styles, status ranges, non-JSON responses, security
// middleware and runtime response validation. catalog.test.ts sends requests to it.
import { Hono, type MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";

import type { Item } from "./generated/types.gen.ts";

import { createRoutes, type Operation, type RouteHandlers } from "./generated/hono.gen.ts";

/** The validated query and headers of the last search, so tests can see what decoding produced. */
export const lastSearch: { query?: unknown; header?: unknown } = {};

const items = new Map<string, Item>();

const touch = (item: Omit<Item, "updatedAt">): Item => ({
    ...item,
    updatedAt: new Date(0).toISOString(),
});

export const handlers = {
    searchItems: c => {
        lastSearch.query = c.req.valid("query");
        lastSearch.header = c.req.valid("header");
        return c.req.valid("query").inStock === false
            ? c.json({ title: "Out of stock items are archived" }, 410)
            : c.json([...items.values()], 200);
    },

    postItems: c => {
        const body = c.req.valid("json");
        if (c.req.valid("query").dryRun) return c.body(null, 204);
        if (body === undefined) return c.json({ title: "An item is required" }, 400);
        const existing = items.get(body.sku);
        if (existing !== undefined) {
            c.header("Location", `/items/${existing.sku}`);
            return c.json(existing, 303);
        }
        const item = touch(body);
        items.set(item.sku, item);
        if (item.name !== "no-location") c.header("Location", `/items/${item.sku}`);
        return c.json(item, 201);
    },

    featuredItems: c => c.json({ items: [...items.values()].slice(0, 1) }, 206),

    getItem: c => {
        const { sku } = c.req.valid("param");
        if (sku === "OLD-0001") return c.redirect("/items/ABC-0001", 302);
        const item = items.get(sku);
        if (item === undefined) return c.body(null, 404);
        return sku === "BAD-0001" ? c.json({ ...item, price: -1 }, 200) : c.json(item, 200);
    },

    updateItem: c => {
        const item = items.get(c.req.valid("param").sku);
        if (item === undefined) throw new HTTPException(404);
        const patched = { ...item, ...c.req.valid("json") };
        items.set(patched.sku, patched);
        return c.json(patched, 200);
    },

    itemOptions: c => {
        c.header("Allow", "GET, PUT, PATCH, OPTIONS");
        return c.body(null, 204);
    },

    itemLabel: c => {
        const { sku } = c.req.valid("param");
        return c.req.valid("query").format === "csv"
            ? c.text(`sku\n${sku}\n`, 203)
            : c.text(`Item ${sku}`, 200);
    },

    itemImage: c => c.body(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 200),

    itemMetadata: c => c.json({ sku: c.req.valid("param").sku, tags: ["lamp"], weight: 1.5 }, 200),

    // The only documented status is 202, so it must be passed: Hono would send 200 without it.
    reserveItem: c => c.json({ id: `r-${c.req.valid("param").sku}` }, 202),

    // 200 is what Hono sends when the status is omitted, and the only status documented here.
    replaceItem: c => {
        const item = touch(c.req.valid("json"));
        items.set(c.req.valid("param").sku, item);
        return c.json(item);
    },

    health: c => c.text("ok", 200),
} satisfies RouteHandlers;

const requireApiKey: MiddlewareHandler = async (c, next) => {
    if (c.req.header("X-Api-Key") !== "secret")
        throw new HTTPException(401, { message: "Unauthorized" });
    await next();
};

export function createApp(): Hono {
    const app = new Hono();
    const middleware = (operation: Operation) =>
        operation.security.length > 0 ? [requireApiKey] : [];
    app.route("/", createRoutes(handlers, { middleware }));
    return app;
}

// Re-seeds the store; the tests share one module instance.
export function reset(): void {
    items.clear();
    items.set("ABC-0001", {
        sku: "ABC-0001",
        name: "Lamp",
        price: 25,
        updatedAt: "2026-01-01T00:00:00Z",
    });
    items.set("BAD-0001", {
        sku: "BAD-0001",
        name: "Broken",
        price: 1,
        updatedAt: "2026-01-01T00:00:00Z",
    });
    delete lastSearch.query;
    delete lastSearch.header;
}
