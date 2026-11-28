// Responses outside status ranges, `default`, and non-JSON formats. Each line marked
// `expect-error` must fail to compile with exactly the listed codes, and no other line may fail.
import type { RouteHandlers } from "../generated/hono.gen.ts";
import type { Item } from "../generated/types.gen.ts";

import { handlers } from "../app.ts";

declare const item: Item;

export const contentlessInRange = {
    ...handlers,
    featuredItems: c => c.json({ items: [] }, 204), // expect-error TS2322 TS2769
} satisfies RouteHandlers;

export const wrongBodyInRange = {
    ...handlers,
    searchItems: c => c.json(item, 410), // expect-error TS2322
} satisfies RouteHandlers;

export const defaultExcludesDocumentedStatus = {
    ...handlers,
    postItems: c => c.json({ title: "Created?" }, 201), // expect-error TS2322
} satisfies RouteHandlers;

export const bodyForEmptyResponse = {
    ...handlers,
    getItem: c => c.json({ title: "Not Found" }, 404), // expect-error TS2322
} satisfies RouteHandlers;

export const undocumentedRedirect = {
    ...handlers,
    getItem: c => c.redirect("/items/ABC-0001", 301), // expect-error TS2322
} satisfies RouteHandlers;

export const jsonForText = {
    ...handlers,
    itemLabel: c => c.json("label", 200), // expect-error TS2322
} satisfies RouteHandlers;

export const textForBinary = {
    ...handlers,
    itemImage: c => c.text("image", 200), // expect-error TS2322
} satisfies RouteHandlers;

export const missingBinaryBody = {
    ...handlers,
    itemImage: c => c.body(null, 200), // expect-error TS2322
} satisfies RouteHandlers;

export const informationalDefault = {
    ...handlers,
    postItems: c => c.json({ title: "Early" }, 103), // expect-error TS2322
} satisfies RouteHandlers;

export const wrongRedirectBody = {
    ...handlers,
    postItems: c => c.json({ title: "Exists" }, 303), // expect-error TS2322
} satisfies RouteHandlers;

export const textOutsideEnum = {
    ...handlers,
    health: c => c.text("down", 200), // expect-error TS2322
} satisfies RouteHandlers;

export const omittedStatus = {
    ...handlers,
    reserveItem: c => c.json({ id: "r-1" }), // expect-error TS2322
} satisfies RouteHandlers;

export const omittedEmptyStatus = {
    ...handlers,
    itemOptions: c => c.body(null), // expect-error TS2322
} satisfies RouteHandlers;
