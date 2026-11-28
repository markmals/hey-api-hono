import { $, type TsDsl, type TypeTsDsl } from "@hey-api/openapi-ts";

import type { RouteOperation } from "../model/operation.ts";
import type { Decoding, ParameterTarget, RouteParameter } from "../model/parameters.ts";
import type { Scalar } from "../model/schema.ts";
import type { GeneratedSymbol, GeneratedSymbols, RequestLayer } from "../symbols.ts";
import type { HonoPlugin } from "../types.ts";
import type { Expression } from "./dsl.ts";
import type { Runtime } from "./runtime.ts";

import { clientInput, type ValidatedPart } from "./client-input.ts";

/** The validation code of one operation and the `Input` type its handler's context gets. */
export interface RequestCode {
    /** The decoded parameter schemas, which must be declared before the routes use them. */
    readonly declarations: ReadonlyArray<TsDsl>;
    /** `sValidator(...)` and `requestBody(...)` calls, in the order they run. */
    readonly middleware: ReadonlyArray<Expression>;
    /** `{ in: ..., out: { param: ..., json: ... } }`, or `undefined` when nothing is validated. */
    readonly input?: TypeTsDsl;
}

const LAYERS: Readonly<Record<ParameterTarget, RequestLayer>> = {
    header: "headers",
    param: "path",
    query: "query",
};

const TARGET_SUFFIX: Readonly<Record<ParameterTarget, string>> = {
    header: "Headers",
    param: "Path",
    query: "Query",
};

export class RequestEmitter {
    readonly #plugin: HonoPlugin["Instance"];
    readonly #runtime: Runtime;
    readonly #symbols: GeneratedSymbols;

    constructor(plugin: HonoPlugin["Instance"], runtime: Runtime, symbols: GeneratedSymbols) {
        this.#plugin = plugin;
        this.#runtime = runtime;
        this.#symbols = symbols;
    }

    /**
     * Declares the decoded parameter schemas of `operation` and returns its validators. Reports
     * a missing validator schema rather than registering a route that would skip validation.
     */
    emit(operation: RouteOperation, name: string, report: (problem: string) => void): RequestCode {
        const declarations: Array<TsDsl> = [];
        const middleware: Array<Expression> = [];
        const parts: Array<ValidatedPart> = [];
        const out = $.type.object();
        for (const target of ["param", "query", "header"] as const) {
            const parameters = operation.parameters.filter(
                parameter => parameter.target === target,
            );
            if (parameters.length === 0) continue;
            const schema = this.#symbols.requestSchema(operation.id, LAYERS[target]);
            if (schema === undefined) {
                report(
                    `the ${this.#plugin.config.validator} plugin generated no schema for the ${LAYERS[target]} parameters`,
                );
                continue;
            }
            const decoded = this.#plugin.symbol(`${name}${TARGET_SUFFIX[target]}`);
            declarations.push(
                $.const(decoded).assign(
                    $(this.#runtime.use("decoded")).call(schema, this.#decoder(parameters)),
                ),
            );
            middleware.push(this.#validator(target, decoded));
            parts.push({ target, parameters, schema: decoded });
            out.prop(target, p =>
                p.type($.type(this.#runtime.use("Validated")).generic($.type.query(decoded))),
            );
        }

        let body: { readonly schema: GeneratedSymbol; readonly required: boolean } | undefined;
        if (operation.body !== undefined) {
            const schema = this.#symbols.requestSchema(operation.id, "body");
            if (schema === undefined) {
                report(
                    `the ${this.#plugin.config.validator} plugin generated no schema for the request body`,
                );
            } else {
                const { mediaTypes, required } = operation.body;
                body = { schema, required };
                middleware.push(
                    $(this.#runtime.use("requestBody")).call(
                        $.fromValue(mediaTypes),
                        $.literal(required),
                        this.#validator("json", schema),
                    ),
                );
                const validated = $.type(this.#runtime.use("Validated")).generic(
                    $.type.query(schema),
                );
                out.prop("json", p =>
                    p.type(required ? validated : $.type.or(validated, "undefined")),
                );
            }
        }

        if (!out.hasProps()) return { declarations, middleware };
        const input = $.type
            .object()
            .prop("in", p => p.type(clientInput(this.#runtime, parts, body)))
            .prop("out", p => p.type(out));
        return { declarations, middleware, input };
    }

    #validator(target: ParameterTarget | "json", schema: GeneratedSymbol): Expression {
        const sValidator = this.#runtime.external("@hono/standard-validator", "sValidator");
        return $(sValidator).call($.literal(target), schema, this.#runtime.use("rejectInvalid"));
    }

    /** `(raw) => ({ id: asNumber(raw.id), ... })`: raw strings to the values the schema expects. */
    #decoder(parameters: ReadonlyArray<RouteParameter>): Expression {
        const value = $.object();
        for (const parameter of parameters) {
            const key =
                parameter.target === "header" ? parameter.name.toLowerCase() : parameter.name;
            value.prop(
                parameter.name,
                this.#decode(parameter.decoding, $("raw").attr(key), parameter),
            );
        }
        return $.func().param("raw").do($.return(value));
    }

    #decode(decoding: Decoding, raw: Expression, parameter: RouteParameter): Expression {
        switch (decoding.kind) {
            case "scalar":
                return this.#scalar(decoding.scalar, raw);
            case "list": {
                const list =
                    decoding.separator === undefined
                        ? $(this.#runtime.use("asList")).call(raw)
                        : $(this.#runtime.use("splitList")).call(
                              raw,
                              parameter.target === "header"
                                  ? $.regexp("\\s*,\\s*")
                                  : $.literal(decoding.separator),
                          );
                const decode = this.#scalarDecoder(decoding.items);
                return decode === undefined
                    ? list
                    : $(this.#runtime.use("mapList")).call(list, decode);
            }
            case "deepObject": {
                const decoders = $.object();
                for (const [property, scalar] of decoding.properties) {
                    const decode = this.#scalarDecoder(scalar);
                    if (decode !== undefined) decoders.prop(property, decode);
                }
                return $(this.#runtime.use("deepObject")).call(
                    "raw",
                    $.literal(parameter.name),
                    decoders,
                );
            }
        }
    }

    #scalar(scalar: Scalar, raw: Expression): Expression {
        const decode = this.#scalarDecoder(scalar);
        return decode === undefined ? raw : $(decode).call(raw);
    }

    #scalarDecoder(scalar: Scalar): GeneratedSymbol | undefined {
        if (scalar === "number") return this.#runtime.use("asNumber");
        return scalar === "boolean" ? this.#runtime.use("asBoolean") : undefined;
    }
}
