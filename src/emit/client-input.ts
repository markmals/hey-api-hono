import { $, type TypeTsDsl } from "@hey-api/openapi-ts";

import type { ParameterTarget, RouteParameter } from "../model/parameters.ts";
import type { GeneratedSymbol } from "../symbols.ts";
import type { Runtime } from "./runtime.ts";

/** One validated part of a request: its target, and the schema `c.req.valid()` reads. */
export interface ValidatedPart {
    readonly target: ParameterTarget;
    readonly parameters: ReadonlyArray<RouteParameter>;
    readonly schema: GeneratedSymbol;
}

/**
 * What a Hono RPC client sends for one parameter, as `hc` serializes it: strings, a list
 * where repeated keys are allowed, and one key per property of a deepObject.
 */
function parameterTypes(
    runtime: Runtime,
    part: ValidatedPart,
    parameter: RouteParameter,
): ReadonlyArray<readonly [key: string, optional: boolean, type: TypeTsDsl]> {
    const { decoding, name } = parameter;
    switch (decoding.kind) {
        case "scalar": {
            const type =
                decoding.scalar === "string"
                    ? $.type(runtime.use("ParamText")).generic(
                          $.type.idx(
                              $.type(runtime.use("Validated")).generic($.type.query(part.schema)),
                              $.type.literal(name),
                          ),
                      )
                    : $.type("string");
            return [[name, !parameter.required, type]];
        }
        case "list":
            return [
                [
                    name,
                    !parameter.required,
                    decoding.separator === undefined
                        ? $.type.or("string", $.type("Array").generic("string"))
                        : $.type("string"),
                ],
            ];
        case "deepObject":
            return [...decoding.properties.keys()].map(
                property => [`${name}[${property}]`, true, $.type("string")] as const,
            );
    }
}

/**
 * The `in` half of an operation's Hono `Input`: what a Hono RPC client sends. A part is
 * optional when none of its parameters is required, so `hc` lets the caller leave it out.
 */
export function clientInput(
    runtime: Runtime,
    parts: ReadonlyArray<ValidatedPart>,
    body: { readonly schema: GeneratedSymbol; readonly required: boolean } | undefined,
): TypeTsDsl {
    const input = $.type.object();
    for (const part of parts) {
        const values = $.type.object();
        for (const parameter of part.parameters) {
            for (const [key, optional, type] of parameterTypes(runtime, part, parameter)) {
                values.prop(key, p => p.optional(optional).type(type));
            }
        }
        const optional = part.parameters.every(parameter => !parameter.required);
        input.prop(part.target, p => p.optional(optional).type(values));
    }
    if (body !== undefined) {
        const type = $.type(runtime.use("SchemaInput")).generic($.type.query(body.schema));
        input.prop("json", p => p.optional(!body.required).type(type));
    }
    return input;
}
