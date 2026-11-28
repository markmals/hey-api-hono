import type { IR } from "@hey-api/openapi-ts";

import type { SourceResponse } from "./spec.ts";

/**
 * Which Hono response helper produces a documented response, and so which `TypedResponse`
 * format the handler must return: `c.json()` is `json`, `c.text()` is `text`, `c.body(data)` is
 * `body`, and `c.body(null)` is `empty`.
 */
export type ResponseFormat = "body" | "empty" | "json" | "text";

/** The status codes a response key covers: one code, a range such as `4XX`, or `default`. */
export type StatusSelector =
    | { readonly kind: "code"; readonly code: number }
    | { readonly kind: "range"; readonly digit: 2 | 3 | 4 | 5 }
    | { readonly kind: "default" };

export interface RouteResponse {
    /** The key as the document writes it: `200`, `2XX` or `default`. */
    readonly key: string;
    readonly status: StatusSelector;
    readonly format: ResponseFormat;
    /** The media type Hey API's types describe; `undefined` when the response has no body. */
    readonly mediaType?: string;
    /** Every media type the document lists for this response. */
    readonly mediaTypes: ReadonlyArray<string>;
    readonly requiredHeaders: ReadonlyArray<string>;
    /** The component the body schema references, when it is one. */
    readonly schemaRef?: string;
    /** Whether the document leaves the body's schema out, so any body of the format matches. */
    readonly schemaless: boolean;
}

const JSON_MEDIA_TYPE = /^application\/(?:[\w.+-]+\+)?json(?:;.*)?$/i;
const TEXT_MEDIA_TYPE = /^text\//i;

/** Whether `mediaType` is JSON: `application/json` or any `+json` structured syntax suffix. */
export function isJsonMediaType(mediaType: string): boolean {
    return JSON_MEDIA_TYPE.test(mediaType);
}

function formatOf(mediaType: string | undefined): ResponseFormat {
    if (mediaType === undefined) return "empty";
    if (isJsonMediaType(mediaType)) return "json";
    return TEXT_MEDIA_TYPE.test(mediaType) ? "text" : "body";
}

function statusOf(key: string): StatusSelector | undefined {
    if (key === "default") return { kind: "default" };
    if (/^[2-5]XX$/i.test(key)) return { kind: "range", digit: Number(key[0]) as 2 | 3 | 4 | 5 };
    if (/^[2-5]\d\d$/.test(key)) return { kind: "code", code: Number(key) };
    return undefined;
}

/** Builds the documented responses of an operation, reporting keys Hono cannot answer with. */
export function routeResponses(
    responses: IR.ResponsesObject,
    source: ReadonlyMap<string, SourceResponse>,
    report: (problem: string) => void,
): ReadonlyArray<RouteResponse> {
    const result: Array<RouteResponse> = [];
    for (const [key, response] of Object.entries(responses)) {
        if (response === undefined) continue;
        const status = statusOf(key);
        if (status === undefined) {
            report(
                key.startsWith("1")
                    ? `response ${key}: Hono cannot send informational (1XX) responses`
                    : `response ${key}: not a status code, a range such as 4XX, or "default"`,
            );
            continue;
        }
        const documented = source.get(key);
        result.push({
            key,
            status,
            format: formatOf(response.mediaType),
            ...(response.mediaType !== undefined && { mediaType: response.mediaType }),
            mediaTypes: documented?.mediaTypes ?? [],
            requiredHeaders: documented?.requiredHeaders ?? [],
            ...(response.schema.$ref !== undefined && { schemaRef: response.schema.$ref }),
            schemaless: response.schema.$ref === undefined && response.schema.type === "unknown",
        });
    }
    return result;
}
