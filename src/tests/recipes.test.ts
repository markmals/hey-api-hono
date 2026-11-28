import { beforeEach, describe, expect, it } from "vitest";

import { createValibotApp } from "./fixtures/recipes/app-valibot.ts";
import { createApp, RecipeStore, type AppEnv } from "./fixtures/recipes/app.ts";

const soup = {
    title: "Soup",
    difficulty: "easy",
    ingredients: [{ name: "water", substitutes: [{ name: "broth" }] }, { name: "salt" }],
};

let env: AppEnv["Bindings"];
const app = createApp();

function request(path: string, init: RequestInit = {}): Promise<Response> {
    return Promise.resolve(app.request(path, init, env));
}

function create(body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return request("/api/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": "key-0001", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
}

beforeEach(() => {
    env = { RECIPES: new RecipeStore() };
});

describe("a mounted sub-application", () => {
    it("serves the documented routes under the mount path, and nothing outside it", async () => {
        expect((await request("/api/recipes")).status).toBe(200);
        expect((await request("/recipes")).status).toBe(404);
    });

    it("runs the parent application's middleware and exposes its variables", async () => {
        const response = await request("/api/recipes", { headers: { "X-Request-Id": "abc" } });
        expect(response.headers.get("X-Request-Id")).toBe("abc");
    });

    it("answers HEAD from the GET route without a body", async () => {
        const response = await request("/api/recipes", { method: "HEAD" });
        expect(response.status).toBe(200);
        expect(await response.text()).toBe("");
    });
});

describe("request validation", () => {
    it("converts path parameters to the schema's types", async () => {
        const created = (await (await create(soup)).json()) as { id: number };
        const response = await request(`/api/recipes/${created.id}`);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ id: created.id, title: "Soup" });
    });

    it("rejects a path parameter the schema does not accept with a problem document", async () => {
        const response = await request("/api/recipes/abc");
        expect(response.status).toBe(400);
        expect(response.headers.get("Content-Type")).toBe("application/problem+json");
        expect(await response.json()).toEqual({
            title: "Bad Request",
            status: 400,
            target: "param",
            issues: [{ message: expect.any(String), path: ["id"] }],
        });
    });

    it("applies query defaults and reads repeated keys as a list", async () => {
        await create(soup);
        await create({ ...soup, title: "Stew", ingredients: [{ name: "water" }] });
        const all = (await (await request("/api/recipes")).json()) as {
            total: number;
            items: Array<unknown>;
        };
        expect(all).toMatchObject({ total: 2 });
        const both = await (await request("/api/recipes?tag=water&tag=salt")).json();
        expect(both).toMatchObject({ total: 1, items: [{ title: "Soup" }] });
        const one = await (await request("/api/recipes?tag=salt&limit=1&offset=0")).json();
        expect(one).toMatchObject({ total: 1 });
    });

    it("leaves error formatting to the application's onError", async () => {
        const response = await request("/api/recipes?limit=500");
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ message: "Bad query", issues: 1 });
    });

    it("rejects a repeated key for a single-valued query parameter", async () => {
        expect((await request("/api/recipes?limit=1&limit=2")).status).toBe(400);
    });

    it("rejects a number with trailing text instead of truncating it", async () => {
        expect((await request("/api/recipes?limit=5px")).status).toBe(400);
        expect((await request("/api/recipes?limit=0x10")).status).toBe(400);
    });

    it("reads header parameters case-insensitively", async () => {
        const response = await request("/api/recipes", {
            method: "POST",
            headers: { "Content-Type": "application/json", "IDEMPOTENCY-KEY": "conflicting" },
            body: JSON.stringify(soup),
        });
        expect(response.status).toBe(422);
    });

    it("rejects a missing required header", async () => {
        const response = await request("/api/recipes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(soup),
        });
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
            target: "header",
            issues: [{ path: ["Idempotency-Key"] }],
        });
    });
});

describe("request bodies", () => {
    it("creates a recipe from a valid body", async () => {
        const response = await create(soup);
        expect(response.status).toBe(201);
        expect(await response.json()).toMatchObject({ id: 1, ...soup });
    });

    it("reports every invalid field without echoing the submitted values", async () => {
        const response = await create({
            title: "",
            difficulty: "impossible",
            ingredients: [],
            password: "hunter2",
        });
        expect(response.status).toBe(400);
        const text = await response.text();
        expect(text).not.toContain("hunter2");
        expect(text).not.toContain("impossible");
        expect(JSON.parse(text)).toMatchObject({
            target: "json",
            issues: [{ path: ["title"] }, { path: ["difficulty"] }, { path: ["ingredients"] }],
        });
    });

    it("answers malformed JSON with 400", async () => {
        const response = await create("{nope");
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
            target: "json",
            issues: [{ message: "Malformed JSON" }],
        });
    });

    it("answers an unsupported media type with 415", async () => {
        const response = await create(JSON.stringify(soup), { "Content-Type": "text/plain" });
        expect(response.status).toBe(415);
        expect(await response.json()).toMatchObject({
            title: "Unsupported Media Type",
            status: 415,
        });
    });

    it("accepts media type parameters", async () => {
        expect(
            (await create(soup, { "Content-Type": "application/json; charset=utf-8" })).status,
        ).toBe(201);
    });

    it("answers a missing required body with 400", async () => {
        const response = await request("/api/recipes", {
            method: "POST",
            headers: { "Idempotency-Key": "key-0001" },
        });
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
            issues: [{ message: "Request body is required" }],
        });
    });

    it("answers a body without a Content-Type with 415", async () => {
        const response = await request("/api/recipes", {
            method: "POST",
            headers: { "Idempotency-Key": "key-0001" },
            body: new TextEncoder().encode(JSON.stringify(soup)),
        });
        expect(response.status).toBe(415);
    });
});

describe("responses", () => {
    it("sends a documented application/problem+json response with that media type", async () => {
        const response = await request("/api/recipes/42");
        expect(response.status).toBe(404);
        expect(response.headers.get("Content-Type")).toBe("application/problem+json");
        expect(await response.json()).toEqual({
            title: "Not Found",
            status: 404,
            detail: "No recipe has id 42",
        });
    });

    it("keeps application/json for statuses documented as JSON", async () => {
        const response = await create(soup);
        expect(response.headers.get("Content-Type")).toBe("application/json");
    });

    it("sends the problem response of another status with its own media type", async () => {
        const response = await create(soup, { "Idempotency-Key": "conflicting" });
        expect(response.status).toBe(422);
        expect(response.headers.get("Content-Type")).toBe("application/problem+json");
    });

    it("sends 204 without a body", async () => {
        await create(soup);
        const response = await request("/api/recipes/1", { method: "DELETE" });
        expect(response.status).toBe(204);
        expect(response.body).toBeNull();
        expect((await request("/api/recipes/1", { method: "DELETE" })).status).toBe(404);
    });

    it("passes an unchecked response through untouched", async () => {
        const response = await request("/api/recipes/999", { method: "DELETE" });
        expect(response.status).toBe(418);
        expect(response.headers.get("Content-Type")).toBe("application/json");
        expect(await response.text()).toBe("teapot");
    });
});

describe("the same handlers with Valibot schemas", () => {
    const valibot = createValibotApp();
    const send = (path: string, init: RequestInit = {}) =>
        Promise.resolve(valibot.request(path, init, env));

    it("converts parameters and applies defaults", async () => {
        const created = await send("/api/recipes", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Idempotency-Key": "key-0001" },
            body: JSON.stringify(soup),
        });
        expect(created.status).toBe(201);
        expect((await send("/api/recipes/1")).status).toBe(200);
        expect(await (await send("/api/recipes?offset=0")).json()).toMatchObject({ total: 1 });
    });

    it("reports invalid input with the same problem document", async () => {
        const response = await send("/api/recipes/abc");
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
            target: "param",
            issues: [{ path: ["id"] }],
        });
    });

    it("never echoes a submitted value that Valibot's message would quote", async () => {
        const response = await send("/api/recipes?difficulty=secret-token");
        expect(response.status).toBe(400);
        const text = await response.text();
        expect(text).not.toContain("secret-token");
        expect(JSON.parse(text)).toMatchObject({
            issues: [{ path: ["difficulty"], message: expect.stringContaining("Expected") }],
        });
    });
});
