import { $, type TypeTsDsl } from "@hey-api/openapi-ts";

import type { RouteOperation } from "../model/operation.ts";
import type { RouteResponse } from "../model/responses.ts";
import type { GeneratedSymbol, GeneratedSymbols } from "../symbols.ts";
import type { HonoPlugin } from "../types.ts";
import type { Expression } from "./dsl.ts";
import type { Runtime } from "./runtime.ts";

/** The response side of one operation: the handler's return type and the response middleware. */
export interface ResponseCode {
    readonly result: TypeTsDsl;
    /** `validateResponse(...)` and `responseMediaTypes(...)`, in the order they wrap the handler. */
    readonly middleware: ReadonlyArray<Expression>;
}

const CONTENTLESS = [101, 204, 205, 304];

/** The `hono/utils/http-status` union of each status range. */
const RANGE_TYPES = {
    2: "SuccessStatusCode",
    3: "RedirectStatusCode",
    4: "ClientErrorStatusCode",
    5: "ServerErrorStatusCode",
} as const;

/** The media type Hono's helper for a format sets; a documented one that differs replaces it. */
const DEFAULT_MEDIA_TYPES = {
    body: undefined,
    empty: undefined,
    json: "application/json",
    text: "text/plain",
} as const;

function bareMediaType(mediaType: string): string {
    return mediaType.replace(/;.*/, "").trim().toLowerCase();
}

function inRange(code: number, digit: number): boolean {
    return Math.floor(code / 100) === digit;
}

export class ResponseEmitter {
    readonly #plugin: HonoPlugin["Instance"];
    readonly #runtime: Runtime;
    readonly #symbols: GeneratedSymbols;

    constructor(plugin: HonoPlugin["Instance"], runtime: Runtime, symbols: GeneratedSymbols) {
        this.#plugin = plugin;
        this.#runtime = runtime;
        this.#symbols = symbols;
    }

    emit(operation: RouteOperation, report: (problem: string) => void): ResponseCode {
        for (const response of operation.responses) {
            if (
                response.status.kind === "code" &&
                response.format !== "empty" &&
                CONTENTLESS.includes(response.status.code)
            ) {
                report(`response ${response.key}: HTTP does not allow a body with this status`);
            }
        }
        const middleware: Array<Expression> = [];
        if (this.#plugin.config.validateResponses) {
            middleware.push(this.#validation(operation, report));
        }
        middleware.push(...this.#mediaTypes(operation.responses));
        return { result: this.#result(operation), middleware };
    }

    /**
     * The union of every documented response, correlated by status, body and format, plus the
     * `uncheckedResponse()` escape hatch; without `strictResponses`, any `Response`.
     */
    #result(operation: RouteOperation): TypeTsDsl {
        const variants: Array<TypeTsDsl> = [];
        for (const response of operation.responses) {
            variants.push(...this.#variants(operation, response));
        }
        this.#runtime.use("uncheckedResponse");
        const escape = this.#plugin.config.strictResponses
            ? this.#runtime.use("UncheckedResponse")
            : "Response";
        return $.type.or(...variants, escape);
    }

    #variants(operation: RouteOperation, response: RouteResponse): ReadonlyArray<TypeTsDsl> {
        const status = this.#statusType(operation.responses, response);
        const use = this.#runtime.use.bind(this.#runtime);
        const variants: Array<TypeTsDsl> = [];
        switch (response.format) {
            case "json":
                variants.push(
                    $.type(use("JsonResponse")).generics(
                        this.#bodyType(operation.id, response),
                        status,
                    ),
                );
                break;
            case "text":
                variants.push($.type(use("TextResponse")).generic(status));
                break;
            case "body":
                variants.push($.type(use("BodyResponse")).generic(status));
                break;
            case "empty":
                variants.push($.type(use("EmptyResponse")).generic(status));
                break;
        }
        const redirect =
            (response.status.kind === "code" && inRange(response.status.code, 3)) ||
            (response.status.kind === "range" && response.status.digit === 3);
        if (redirect && response.format === "empty") {
            variants.push(
                $.type(use("RedirectResponse")).generic(
                    this.#statusType(operation.responses, response),
                ),
            );
        }
        return variants;
    }

    /**
     * The status codes one response covers: its code; its range minus the codes documented
     * separately; or, for `default`, every status no other response covers. Statuses that cannot
     * carry a body are left out of a response that has one.
     */
    #statusType(responses: ReadonlyArray<RouteResponse>, response: RouteResponse): TypeTsDsl {
        const { status } = response;
        if (status.kind === "code") return $.type.literal(status.code);
        const statusType = (name: string) =>
            $.type(this.#runtime.external("hono/utils/http-status", name, "type"));
        const codes = responses.flatMap(other =>
            other.status.kind === "code" ? [other.status.code] : [],
        );
        const contentful = response.format !== "empty";
        if (status.kind === "range") {
            const excluded = codes.filter(code => inRange(code, status.digit));
            if (contentful)
                excluded.push(...CONTENTLESS.filter(code => inRange(code, status.digit)));
            return this.#exclude(
                statusType(RANGE_TYPES[status.digit]),
                excluded.map(code => $.type.literal(code)),
            );
        }
        const ranges = responses.flatMap(other =>
            other.status.kind === "range" ? [statusType(RANGE_TYPES[other.status.digit])] : [],
        );
        const base = statusType(contentful ? "ContentfulStatusCode" : "StatusCode");
        return this.#exclude(base, [...codes.map(code => $.type.literal(code)), ...ranges]);
    }

    #exclude(base: TypeTsDsl, excluded: ReadonlyArray<TypeTsDsl>): TypeTsDsl {
        return excluded.length === 0
            ? base
            : $.type("Exclude").generics(base, $.type.or(...excluded));
    }

    /**
     * The body type `@hey-api/typescript` generated for one response. Its 2XX bodies are keyed in
     * the operation's `Responses` map and its 4XX and 5XX bodies in `Errors`; `default` can land
     * in either, so it is looked up in their intersection.
     */
    #bodyType(operationId: string, response: RouteResponse): TypeTsDsl {
        const responses = this.#symbols.responseTypes(operationId, "responses");
        const errors = this.#symbols.responseTypes(operationId, "errors");
        const { status } = response;
        const digit =
            status.kind === "code"
                ? Math.floor(status.code / 100)
                : status.kind === "range"
                  ? status.digit
                  : undefined;
        const maps: Array<GeneratedSymbol> = [];
        if (digit === 2 || digit === undefined) maps.push(...(responses ? [responses] : []));
        if (digit === 4 || digit === 5 || digit === undefined)
            maps.push(...(errors ? [errors] : []));
        if (maps.length === 0) return $.type("unknown");
        const key =
            status.kind === "code" ? $.type.literal(status.code) : $.type.literal(response.key);
        const map = maps.length === 1 ? $.type(maps[0]!) : $.type.and(...maps);
        return $.type.idx(map, key);
    }

    /** `responseMediaTypes({ 404: 'application/problem+json', ... })`, when any status needs it. */
    #mediaTypes(responses: ReadonlyArray<RouteResponse>): ReadonlyArray<Expression> {
        const entries: Record<string, string | null> = {};
        let needed = false;
        for (const response of responses) {
            const documented =
                response.mediaTypes.length === 1
                    ? bareMediaType(response.mediaTypes[0]!)
                    : undefined;
            const replace =
                documented !== undefined &&
                documented !== DEFAULT_MEDIA_TYPES[response.format] &&
                response.format !== "empty";
            entries[response.key] = replace ? documented : null;
            needed ||= replace;
        }
        return needed
            ? [$(this.#runtime.use("responseMediaTypes")).call($.fromValue(entries))]
            : [];
    }

    /** `validateResponse({ 200: { mediaTypes, headers, schema }, ... })`. */
    #validation(operation: RouteOperation, report: (problem: string) => void): Expression {
        const rules = $.object();
        const successes = operation.responses.filter(
            response =>
                response.status.kind === "default" ||
                (response.status.kind === "code"
                    ? inRange(response.status.code, 2)
                    : response.status.digit === 2),
        );
        for (const response of operation.responses) {
            const rule = $.object()
                .prop("mediaTypes", $.fromValue(response.mediaTypes.map(bareMediaType)))
                .prop("headers", $.fromValue(response.requiredHeaders));
            if (response.format === "json" && !response.schemaless) {
                const schema =
                    (response.schemaRef && this.#symbols.componentSchema(response.schemaRef)) ||
                    (successes.length === 1 && successes[0] === response
                        ? this.#symbols.successSchema(operation.id)
                        : undefined);
                if (schema === undefined) {
                    report(
                        `response ${response.key}: validateResponses needs its JSON schema in components/schemas`,
                    );
                } else {
                    rule.prop("schema", schema);
                }
            }
            rules.prop(response.key, rule);
        }
        return $(this.#runtime.use("validateResponse")).call(rules);
    }
}
