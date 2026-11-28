import { $, type TypeTsDsl } from "@hey-api/openapi-ts";

import type { RouteOperation } from "../model/operation.ts";
import type { RouteResponse } from "../model/responses.ts";
import type { GeneratedSymbol, GeneratedSymbols } from "../symbols.ts";
import type { HonoPlugin } from "../types.ts";
import type { Expression } from "./dsl.ts";
import type { Runtime } from "./runtime.ts";

import { CONTENTLESS, inRange, statusType } from "./statuses.ts";

/** The response side of one operation: the handler's return type and how its responses are sent. */
export interface ResponseCode {
    readonly result: TypeTsDsl;
    /** The options of `respond()`, when the handler's responses need adjusting or checking. */
    readonly respond?: Expression;
}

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
        const options = $.object();
        const mediaTypes = this.#mediaTypes(operation.responses);
        if (mediaTypes !== undefined) options.prop("mediaTypes", $.fromValue(mediaTypes));
        if (this.#plugin.config.validateResponses) {
            options.prop("rules", this.#rules(operation, report));
        }
        const result = this.#result(operation, report);
        if (!options.hasProps()) return { result };
        this.#runtime.use("respond");
        return { result, respond: options };
    }

    /**
     * The union of every documented response, correlated by status, body and format, plus the
     * `uncheckedResponse()` escape hatch; without `strictResponses`, any `Response`.
     */
    #result(operation: RouteOperation, report: (problem: string) => void): TypeTsDsl {
        const variants = operation.responses.flatMap(response =>
            this.#variants(operation, response, report),
        );
        this.#runtime.use("uncheckedResponse");
        if (!this.#plugin.config.strictResponses) return $.type.or(...variants, "Response");
        const strict = [this.#runtime.use("OmittedStatus"), this.#runtime.use("UncheckedResponse")];
        return $.type.or(...variants, ...strict);
    }

    #variants(
        operation: RouteOperation,
        response: RouteResponse,
        report: (problem: string) => void,
    ): ReadonlyArray<TypeTsDsl> {
        const status = () => statusType(this.#runtime, operation.responses, response);
        const use = (name: Parameters<Runtime["use"]>[0]) => $.type(this.#runtime.use(name));
        switch (response.format) {
            case "json": {
                const body = this.#bodyType(operation.id, response);
                if (body === undefined && !response.schemaless) {
                    report(
                        `response ${response.key}: @hey-api/typescript generates no type for this body, as for any inline 3XX body; reference a schema in components/schemas`,
                    );
                }
                return [use("JsonResponse").generics(body ?? "unknown", status())];
            }
            case "text":
                return [
                    use("TextResponse").generics(
                        this.#bodyType(operation.id, response) ?? "string",
                        status(),
                    ),
                ];
            case "body":
                return [use("BodyResponse").generic(status())];
            case "empty": {
                const redirect =
                    response.status.kind === "code"
                        ? inRange(response.status.code, 3)
                        : response.status.kind === "range" && response.status.digit === 3;
                const empty = use("EmptyResponse").generic(status());
                return redirect ? [empty, use("RedirectResponse").generic(status())] : [empty];
            }
        }
    }

    /**
     * The body type `@hey-api/typescript` generated for one response, or `undefined` when it
     * generated none. Its 2XX bodies are keyed in the operation's `Responses` map and its 4XX and
     * 5XX bodies in `Errors`; `default` can land in either, so it is taken from whichever has it.
     * 3XX bodies are in neither, so only a component reference can type them.
     */
    #bodyType(operationId: string, response: RouteResponse): TypeTsDsl | undefined {
        const { status } = response;
        const digit =
            status.kind === "code"
                ? Math.floor(status.code / 100)
                : status.kind === "range"
                  ? status.digit
                  : undefined;
        if (digit === 3) {
            const component = response.schemaRef && this.#symbols.componentType(response.schemaRef);
            return component ? $.type(component) : undefined;
        }
        const maps: Array<GeneratedSymbol> = [];
        const responses = this.#symbols.responseTypes(operationId, "responses");
        const errors = this.#symbols.responseTypes(operationId, "errors");
        if (responses && (digit === 2 || digit === undefined)) maps.push(responses);
        if (errors && (digit === 4 || digit === 5 || digit === undefined)) maps.push(errors);
        if (maps.length === 0) return undefined;
        const key =
            status.kind === "code" ? $.type.literal(status.code) : $.type.literal(response.key);
        if (maps.length === 1) return $.type.idx($.type(maps[0]!), key);
        // `Extract<Responses | Errors, { default: unknown }>['default']`: no parentheses to lose.
        const withKey = $.type.object().prop(response.key, p => p.type("unknown"));
        return $.type.idx($.type("Extract").generics($.type.or(...maps), withKey), key);
    }

    /** `{ 404: 'application/problem+json', ... }`, when any status needs its media type set. */
    #mediaTypes(
        responses: ReadonlyArray<RouteResponse>,
    ): Record<string, string | null> | undefined {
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
        return needed ? entries : undefined;
    }

    /** `{ 200: { mediaTypes, headers, schema }, ... }`: what `validateResponses` checks. */
    #rules(operation: RouteOperation, report: (problem: string) => void): Expression {
        this.#runtime.use("ResponseValidationError");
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
        return rules;
    }
}
